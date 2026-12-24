"""Pessimistic tests: /api/products sorting and price filters must apply the
same < 1,000 CLP floor that map_product_read applies to the response.

Regression: orphan products stored with placeholder prices (e.g. $1) were
returned as "no price" but still sorted first on price-asc and matched the
cheap-price filters, so they topped the home catalog.
"""

import pytest
from httpx import ASGITransport, AsyncClient

from src.database import async_session_factory
from src.main import app
from src.models import Product


def _product(pid: str, normal, discount=None) -> Product:
    return Product(
        id=f"gmo:{pid}",
        store="gmo",
        store_product_id=pid,
        brand="Brand",
        model_name=f"Model {pid}",
        category="sol",
        url=f"https://gmo.cl/{pid}",
        current_price_normal=normal,
        current_price_discount=discount,
        current_in_stock=True,
    )


@pytest.fixture
async def seeded():
    async with async_session_factory() as session:
        session.add_all(
            [
                # Orphan: placeholder $1 price, shown as "no price".
                _product("orphan", normal=1),
                # Corrupt discount: shown at its valid normal price (46,900).
                _product("bad-discount", normal=46900, discount=1),
                _product("cheap", normal=20000),
                _product("mid", normal=60000, discount=30000),
                _product("pricey", normal=150000),
            ]
        )
        await session.commit()


async def _get(query: str) -> list[dict]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get(f"/api/products?{query}")
    assert res.status_code == 200
    return res.json()


def _ids(rows: list[dict]) -> list[str]:
    return [r["store_product_id"] for r in rows]


@pytest.mark.asyncio
async def test_price_asc_puts_placeholder_price_last(seeded):
    rows = await _get("sort_by=price-asc")
    assert _ids(rows) == ["cheap", "mid", "bad-discount", "pricey", "orphan"]
    # The response hides the placeholder, so the sort must agree with it.
    orphan = rows[-1]
    assert orphan["current_price_normal"] is None
    assert orphan["current_price_discount"] is None


@pytest.mark.asyncio
async def test_price_desc_ignores_corrupt_discount(seeded):
    rows = await _get("sort_by=price-desc")
    assert _ids(rows) == ["pricey", "bad-discount", "mid", "cheap", "orphan"]


@pytest.mark.asyncio
async def test_discount_sort_ignores_corrupt_discount(seeded):
    rows = await _get("sort_by=discount")
    assert _ids(rows)[0] == "mid"
    bad = next(r for r in rows if r["store_product_id"] == "bad-discount")
    assert bad["current_price_discount"] is None


@pytest.mark.asyncio
@pytest.mark.parametrize("deal", ["under-50k", "under-100k"])
async def test_cheap_deals_exclude_placeholder_price(seeded, deal):
    ids = _ids(await _get(f"deal={deal}"))
    assert "orphan" not in ids
    assert "cheap" in ids


@pytest.mark.asyncio
async def test_under_50k_uses_valid_normal_when_discount_is_corrupt(seeded):
    ids = _ids(await _get("deal=under-50k"))
    # Effective price is 46,900 (valid normal), not the corrupt $1 discount.
    assert "bad-discount" in ids
    assert set(ids) == {"cheap", "mid", "bad-discount"}


@pytest.mark.asyncio
@pytest.mark.parametrize("deal", ["disc-40", "disc-20"])
async def test_discount_deals_exclude_corrupt_discount(seeded, deal):
    ids = _ids(await _get(f"deal={deal}"))
    assert ids == ["mid"]


@pytest.mark.asyncio
async def test_max_price_excludes_placeholder_price(seeded):
    rows = await _get("max_price=50000&sort_by=price-asc")
    assert _ids(rows) == ["cheap", "mid", "bad-discount"]


@pytest.mark.asyncio
async def test_min_price_uses_valid_normal_when_discount_is_corrupt(seeded):
    ids = _ids(await _get("min_price=40000&sort_by=price-asc"))
    assert ids == ["bad-discount", "pricey"]


@pytest.mark.asyncio
async def test_total_count_header_matches_filtered_rows(seeded):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/products?deal=under-50k")
    assert res.headers["X-Total-Count"] == str(len(res.json())) == "3"
