"""Production entry point: wait for PostgreSQL, migrate, then serve one API worker."""
from __future__ import annotations

import asyncio
import logging
import os
import subprocess

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from redis.asyncio import Redis

from .config import settings
from .database import _ping_database, get_engine
from ..services.session import LEGACY_SESSION_PREFIX

logger = logging.getLogger(__name__)


async def wait_for_database() -> None:
    engine = get_engine()
    try:
        for attempt in range(max(1, settings.database_connect_retries)):
            try:
                await _ping_database(engine)
                return
            except Exception:
                if attempt + 1 >= max(1, settings.database_connect_retries):
                    raise RuntimeError("Database did not become ready") from None
                await asyncio.sleep(settings.database_connect_retry_interval_seconds)
    finally:
        await engine.dispose()


async def unknown_revisions(config: Config) -> set[str]:
    """Revisions recorded in the database that this image does not contain."""
    known = {script.revision for script in ScriptDirectory.from_config(config).walk_revisions()}
    engine = get_engine()
    try:
        async with engine.connect() as connection:
            current = await connection.run_sync(
                lambda sync: MigrationContext.configure(sync).get_current_heads()
            )
    finally:
        await engine.dispose()
    return set(current) - known


def migrate() -> None:
    """Upgrade the schema, unless a newer release has already moved past it.

    Rolling back to this image must still start it, and Alembic refuses to run
    against a revision it cannot find. Migrations are therefore additive: a
    column or table is dropped only after a release that no longer uses it.
    """
    unknown = asyncio.run(unknown_revisions(Config("alembic.ini")))
    if unknown:
        logger.warning(
            "Database schema is newer than this image (unknown revision %s); starting without migrating",
            ", ".join(sorted(unknown)),
        )
        return
    subprocess.run(["alembic", "upgrade", "head"], check=True)


async def forget_cached_logins() -> None:
    """Delete cached sessions from releases that kept AniList logins in them.

    Players stay signed in: a session missing from the cache is read from the
    database. Runs on every start, since a rollback could write new ones.
    """
    if not settings.redis_url:
        return
    client = Redis.from_url(settings.redis_url, socket_connect_timeout=5, socket_timeout=5)
    try:
        keys = [key async for key in client.scan_iter(match=f"{LEGACY_SESSION_PREFIX}*", count=500)]
        if keys:
            await client.delete(*keys)
            # The append-only file keeps deleted values until it is rewritten.
            await client.bgrewriteaof()
            logger.warning("Deleted %d cached sessions that held AniList logins", len(keys))
    except Exception:
        logger.warning("Could not check the cache for old AniList logins", exc_info=True)
    finally:
        await client.aclose()


if __name__ == "__main__":
    if not settings.session_cookie_secure:
        raise RuntimeError("Production requires SESSION_COOKIE_SECURE=true")
    if settings.session_secret in {"change-me", "dev-insecure-session-secret"}:
        raise RuntimeError("Production requires a generated session secret")
    asyncio.run(wait_for_database())
    migrate()
    asyncio.run(forget_cached_logins())
    # OAuth callback query strings contain one-time credentials.
    os.execvp("uvicorn", ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"])
