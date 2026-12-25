"""Resize products.embedding when EMBEDDING_DIMENSION changes.

``SQLModel.metadata.create_all`` never alters an existing column, so switching
from nomic-embed-text (768) to bge-m3 (1024) would leave a vector(768) column
and every reindex UPDATE would fail. Old vectors are meaningless for the new
model, so the column is retyped with ``USING NULL`` and the reindex refills it.
"""

import pytest

from src.config import Settings
from src.database import embedding_dimension_migration, ensure_embedding_dimension


def test_matching_dimension_needs_no_migration():
    assert embedding_dimension_migration("vector(1024)", 1024) is None


def test_changed_dimension_retypes_the_column_and_clears_vectors():
    sql = embedding_dimension_migration("vector(768)", 1024)
    assert sql == "ALTER TABLE products ALTER COLUMN embedding TYPE vector(1024) USING NULL"


def test_missing_column_or_unknown_type_is_left_alone():
    assert embedding_dimension_migration(None, 1024) is None
    assert embedding_dimension_migration("jsonb", 1024) is None
    assert embedding_dimension_migration("vector", 1024) is None


def test_dimension_must_be_a_positive_integer():
    with pytest.raises(ValueError):
        embedding_dimension_migration("vector(768)", 0)


class _Result:
    def __init__(self, value):
        self._value = value

    def scalar(self):
        return self._value


class _FakeConn:
    def __init__(self, current_type):
        self.current_type = current_type
        self.executed: list[str] = []

    async def execute(self, statement, *_args, **_kwargs):
        sql = str(statement)
        self.executed.append(sql)
        if "format_type" in sql:
            return _Result(self.current_type)
        return _Result(None)


@pytest.mark.asyncio
async def test_ensure_runs_the_alter_only_when_the_dimension_differs():
    stale = _FakeConn("vector(768)")
    assert await ensure_embedding_dimension(stale, 1024) is True
    assert stale.executed[-1] == "ALTER TABLE products ALTER COLUMN embedding TYPE vector(1024) USING NULL"

    current = _FakeConn("vector(1024)")
    assert await ensure_embedding_dimension(current, 1024) is False
    assert not any(sql.startswith("ALTER") for sql in current.executed)


def test_defaults_use_the_multilingual_model_and_its_dimension():
    fields = Settings.model_fields
    assert fields["OLLAMA_EMBED_MODEL"].default == "bge-m3"
    assert fields["EMBEDDING_DIMENSION"].default == 1024
