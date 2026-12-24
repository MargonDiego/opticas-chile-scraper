"""nomic-embed-text task prefixes on every embedding call site.

nomic-embed-text is trained with "search_query: " / "search_document: "
prefixes; without them query and product vectors land in the same region and
every similarity collapses into a narrow band (0.66-0.79 in production).
"""

from datetime import datetime

import pytest
from httpx import ASGITransport, AsyncClient

import src.main as main_module
from src.config import settings
from src.models import Product, ProductRead
from src.services.embedding_text import with_embedding_prefix


# --- pure helper ---------------------------------------------------------------

def test_nomic_query_prefix():
    assert with_embedding_prefix("lentes para leer", "query", model="nomic-embed-text") == (
        "search_query: lentes para leer"
    )


def test_nomic_document_prefix():
    assert with_embedding_prefix("Ray-Ban Aviator", "document", model="nomic-embed-text") == (
        "search_document: Ray-Ban Aviator"
    )


def test_tagged_nomic_model_still_gets_prefixes():
    assert with_embedding_prefix("x", "query", model="nomic-embed-text:latest").startswith("search_query: ")
    assert with_embedding_prefix("x", "query", model="NOMIC-EMBED-TEXT:v1.5").startswith("search_query: ")


def test_other_models_get_the_text_unchanged():
    assert with_embedding_prefix("Ray-Ban", "document", model="bge-m3") == "Ray-Ban"
    assert with_embedding_prefix("Ray-Ban", "query", model="mxbai-embed-large") == "Ray-Ban"


def test_empty_text_stays_empty_so_callers_still_skip_it():
    assert with_embedding_prefix("", "document", model="nomic-embed-text") == ""
    assert with_embedding_prefix("   ", "query", model="nomic-embed-text") == ""


def test_unknown_purpose_is_rejected():
    with pytest.raises(ValueError):
        with_embedding_prefix("x", "passage", model="nomic-embed-text")


def test_default_model_comes_from_settings(monkeypatch):
    monkeypatch.setattr(settings, "OLLAMA_EMBED_MODEL", "nomic-embed-text")
    assert with_embedding_prefix("x", "query") == "search_query: x"
    monkeypatch.setattr(settings, "OLLAMA_EMBED_MODEL", "bge-m3")
    assert with_embedding_prefix("x", "query") == "x"


# --- call sites ------------------------------------------------------------------

@pytest.fixture
def nomic(monkeypatch):
    monkeypatch.setattr(settings, "OLLAMA_EMBED_MODEL", "nomic-embed-text")


@pytest.fixture
def captured(monkeypatch):
    texts: list[str] = []

    async def _embedding(text):
        texts.append(text)
        return [0.01] * 8

    monkeypatch.setattr(main_module.ollama_service, "get_embedding", _embedding)
    return texts


@pytest.mark.asyncio
async def test_semantic_search_embeds_the_query_with_the_query_prefix(nomic, captured, monkeypatch):
    catalog = [
        ProductRead(
            id="p1", store="gmo", store_product_id="p1", brand="Polaroid",
            model_name="Polaroid Kids", category="opticos", url="https://x.cl",
            created_at=datetime(2024, 1, 1), updated_at=datetime(2024, 1, 1),
        )
    ]

    async def _catalog(_session):
        return catalog, None

    monkeypatch.setattr(main_module, "get_cached_catalog", _catalog)
    transport = ASGITransport(app=main_module.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/products/search/semantic", json={"query": "armazon para niño", "limit": 5}
        )
    assert response.status_code == 200
    assert captured == ["search_query: armazón para niño"]


@pytest.mark.asyncio
async def test_reindex_embeds_products_with_the_document_prefix(nomic, captured, monkeypatch):
    from tests.test_reindex import ADMIN_KEY, _make_product, _seed

    monkeypatch.setattr(settings, "ADMIN_API_KEY", ADMIN_KEY)
    await _seed(_make_product("gmo:prefix-1"))
    transport = ASGITransport(app=main_module.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/admin/embeddings/reindex", headers={"X-API-Key": ADMIN_KEY}
        )
    assert response.status_code == 200
    assert captured, "reindex embedded nothing"
    assert all(text.startswith("search_document: ") for text in captured)


@pytest.mark.asyncio
async def test_scraper_embeds_products_with_the_document_prefix(nomic, monkeypatch):
    from src.scrapers import registry
    from tests.test_embedding_parity import _FakeScraper, _item

    texts: list[str] = []

    async def _embedding(text):
        texts.append(text)
        return [0.01] * 768

    monkeypatch.setattr(registry.ollama_service, "get_embedding", _embedding)

    class _Scraper(_FakeScraper):
        items = [_item("Armazón liviano")]

    monkeypatch.setitem(registry.SCRAPER_REGISTRY, "gmo", _Scraper)
    await registry.execute_scrape_for_store("gmo")
    assert texts and all(text.startswith("search_document: ") for text in texts)


@pytest.mark.asyncio
async def test_advisor_embeds_the_message_with_the_query_prefix(nomic, captured, monkeypatch):
    async def _catalog(_session):
        return [], None

    monkeypatch.setattr(main_module, "get_cached_catalog", _catalog)

    async def _answer(*_a, **_k):
        return "Respuesta."

    monkeypatch.setattr(main_module.ollama_service, "ask_advisor", _answer)
    transport = ASGITransport(app=main_module.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await client.post("/api/advisor/chat", json={"message": "lentes para leer"})
    assert captured and captured[0] == "search_query: lentes para leer"
