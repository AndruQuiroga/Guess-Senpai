"""An image must still start after a newer release migrated the database."""
from __future__ import annotations

import asyncio
import os
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core import database, production
from app.core.config import get_settings

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(params=["sqlite", "postgresql"])
def database_url(request, tmp_path, monkeypatch):
    if request.param == "sqlite":
        url = f"sqlite+aiosqlite:///{tmp_path / 'app.db'}"
    else:
        url = os.environ.get("TEST_ROLLBACK_POSTGRES_URL")
        if not url:
            pytest.skip("requires disposable PostgreSQL")
    # The migration step runs in a subprocess, as it does in the container.
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.chdir(ROOT)
    monkeypatch.setattr(get_settings(), "database_url", url)
    monkeypatch.setattr(database, "_engine", None)
    monkeypatch.setattr(database, "_session_factory", None)
    # Tests that run Alembic in-process disable every existing logger.
    monkeypatch.setattr(production.logger, "disabled", False)
    return url


def _version(url: str, change_to: str | None = None) -> str:
    async def run():
        db = create_async_engine(url)
        try:
            async with db.begin() as connection:
                if change_to:
                    await connection.execute(text("UPDATE alembic_version SET version_num = :v"), {"v": change_to})
                return (await connection.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
        finally:
            await db.dispose()

    return asyncio.run(run())


def test_migrates_then_tolerates_a_newer_schema(database_url, caplog):
    head = ScriptDirectory.from_config(Config(str(ROOT / "alembic.ini"))).get_current_head()
    production.migrate()
    assert _version(database_url) == head
    production.migrate()
    assert "newer than this image" not in caplog.text

    _version(database_url, change_to="209901010001_from_a_newer_release")
    production.migrate()
    assert "newer than this image" in caplog.text
    assert _version(database_url) == "209901010001_from_a_newer_release"


def test_logins_stored_during_a_rollback_are_erased(database_url):
    production.migrate()

    async def run(statement):
        db = create_async_engine(database_url)
        try:
            async with db.begin() as connection:
                result = await connection.execute(text(statement))
                return result.one() if result.returns_rows else None
        finally:
            await db.dispose()

    # The older release writes logins, and the migration will not run again.
    asyncio.run(run("DELETE FROM users WHERE id = 6"))
    asyncio.run(run("INSERT INTO users (id, username, access_token, refresh_token) VALUES (6, 'kept', 'LOGIN', 'REFRESH')"))
    production.migrate()
    asyncio.run(production.erase_stored_logins())
    row = asyncio.run(run("SELECT username, access_token, refresh_token FROM users WHERE id = 6"))
    assert tuple(row) == ("kept", "", None)


@pytest.mark.parametrize("database_url", ["sqlite"], indirect=True)
def test_other_migration_failures_still_stop_the_start(database_url, monkeypatch):
    def broken(*args, **kwargs):
        raise production.subprocess.CalledProcessError(1, "alembic")

    monkeypatch.setattr(production.subprocess, "run", broken)
    with pytest.raises(production.subprocess.CalledProcessError):
        production.migrate()
