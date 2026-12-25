"""HTTP contract of ``OllamaService.get_embedding``.

Product text is composed up to 1200 characters. Small multilingual models
(paraphrase-multilingual: 128 tokens) reject that on the legacy
``/api/embeddings`` endpoint with "the input length exceeds the context
length", so every product would stay without a vector. ``/api/embed`` with
``truncate`` cuts the input to the model context instead.
"""

import json

import httpx
import pytest

from src.config import settings
from src.services.ollama import ollama_service
from tests.test_advisor_stream import _patch_ollama_http

DIM = 768


@pytest.fixture(autouse=True)
def _dimension(monkeypatch):
    monkeypatch.setattr(settings, "EMBEDDING_DIMENSION", DIM)


def _recorder(routes):
    """Answer by path; record every (path, json body) the client sent."""
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content or b"{}")
        calls.append((request.url.path, body))
        status, payload = routes.get(request.url.path, (404, {"error": "not found"}))
        return httpx.Response(status, json=payload)

    return handler, calls


@pytest.mark.asyncio
async def test_uses_the_embed_endpoint_with_truncation(monkeypatch):
    handler, calls = _recorder({"/api/embed": (200, {"embeddings": [[0.5] * DIM]})})
    _patch_ollama_http(monkeypatch, handler)
    long_text = "Lentes Ópticos Chaiten " + "diseño clásico " * 100

    vector = await ollama_service.get_embedding(long_text)

    assert vector == [0.5] * DIM
    path, body = calls[0]
    assert path == "/api/embed"
    assert body["input"] == long_text.strip()
    assert body["truncate"] is True
    assert body["model"] == ollama_service.embed_model
    assert body["keep_alive"] == "30m"


@pytest.mark.asyncio
async def test_falls_back_to_the_legacy_endpoint_on_old_ollama(monkeypatch):
    handler, calls = _recorder({"/api/embeddings": (200, {"embedding": [0.25] * DIM})})
    _patch_ollama_http(monkeypatch, handler)

    vector = await ollama_service.get_embedding("Ray-Ban Aviator")

    assert vector == [0.25] * DIM
    assert [path for path, _ in calls] == ["/api/embed", "/api/embeddings"]
    assert calls[1][1]["prompt"] == "Ray-Ban Aviator"


@pytest.mark.asyncio
async def test_a_vector_of_the_wrong_dimension_is_rejected(monkeypatch):
    """A 1024-d model behind a vector(768) column would fail every UPDATE."""
    handler, _ = _recorder(
        {
            "/api/embed": (200, {"embeddings": [[0.1] * 1024]}),
            "/api/embeddings": (200, {"embedding": [0.1] * 1024}),
        }
    )
    _patch_ollama_http(monkeypatch, handler)

    assert await ollama_service.get_embedding("Oakley Holbrook") is None


@pytest.mark.asyncio
async def test_an_ollama_error_returns_none(monkeypatch):
    handler, _ = _recorder(
        {"/api/embed": (500, {"error": "the input length exceeds the context length"})}
    )
    _patch_ollama_http(monkeypatch, handler)

    assert await ollama_service.get_embedding("Oakley Holbrook") is None


@pytest.mark.asyncio
async def test_a_model_that_was_never_pulled_is_logged_by_name(monkeypatch, caplog):
    """/api/embed answers 404 for a missing model too; the fallback must not hide it."""
    missing = {"error": f"model \"{ollama_service.embed_model}\" not found, try pulling it first"}
    handler, _ = _recorder({"/api/embed": (404, missing), "/api/embeddings": (404, missing)})
    _patch_ollama_http(monkeypatch, handler)

    with caplog.at_level("WARNING", logger="src.services.ollama"):
        assert await ollama_service.get_embedding("Oakley Holbrook") is None

    assert "not found, try pulling it first" in caplog.text


@pytest.mark.asyncio
async def test_blank_text_makes_no_request(monkeypatch):
    handler, calls = _recorder({})
    _patch_ollama_http(monkeypatch, handler)

    assert await ollama_service.get_embedding("   ") is None
    assert calls == []
