"""Sessions hold who signed in, never the AniList login itself."""
from __future__ import annotations

import time
from datetime import timezone

import pytest
from sqlalchemy import event, select

from app.core import production
from app.core.database import get_session_factory
from app.db.models import Session, User
from app.services.cache import InMemoryCache
from app.services.session import SESSION_PREFIX, SessionData, SessionManager


def _session() -> SessionData:
    now = time.time()
    return SessionData(user_id=5, username="senpai", avatar=None, expires_at=now + 3600, created_at=now)


@pytest.mark.asyncio
async def test_session_survives_a_lost_cache_and_stores_no_login():
    signed = await SessionManager("secret", InMemoryCache()).issue_session(_session())
    async with get_session_factory()() as session:
        user = (await session.execute(select(User).where(User.id == 5))).scalar_one()
    assert (user.username, user.access_token, user.refresh_token) == ("senpai", "", None)

    # SQLite drops the time zone that PostgreSQL keeps.
    def as_utc(row, _context):
        row.issued_at = row.issued_at.replace(tzinfo=timezone.utc)
        row.expires_at = row.expires_at.replace(tzinfo=timezone.utc)

    event.listen(Session, "load", as_utc)
    try:
        found = await SessionManager("secret", InMemoryCache()).get_session(signed)
    finally:
        event.remove(Session, "load", as_utc)
    assert found is not None and (found.user_id, found.username) == (5, "senpai")


@pytest.mark.asyncio
async def test_cached_session_round_trip_has_no_login():
    cache = InMemoryCache()
    manager = SessionManager("secret", cache)
    signed = await manager.issue_session(_session())
    found = await manager.get_session(signed)
    assert found is not None and found.user_id == 5
    [key] = [key for key in cache._store if key.startswith(SESSION_PREFIX)]
    assert not {"access_token", "refresh_token"} & set(cache._store[key][0])
    await manager.revoke_session(signed)
    assert await manager.get_session(signed) is None


class FakeRedis:
    def __init__(self, keys, broken=False):
        self.keys, self.broken, self.rewrites, self.closed = set(keys), broken, 0, False

    async def scan_iter(self, match, count):
        if self.broken:
            raise ConnectionError("synthetic")
        for key in list(self.keys):
            if key.startswith(match.removesuffix("*")):
                yield key

    async def delete(self, *keys):
        self.keys -= set(keys)

    async def bgrewriteaof(self):
        self.rewrites += 1

    async def aclose(self):
        self.closed = True


@pytest.mark.asyncio
@pytest.mark.parametrize("broken", [False, True])
async def test_start_empties_only_the_session_cache(monkeypatch, broken):
    keep = {"guesssenpai:auth:state:x", "anilist:popular"}
    redis = FakeRedis(keep | {f"{SESSION_PREFIX}old"}, broken)
    monkeypatch.setattr(production.settings, "redis_url", "redis://synthetic")
    monkeypatch.setattr(production.Redis, "from_url", lambda *args, **kwargs: redis)
    await production.clear_session_cache()  # a cache outage must not stop the start
    assert redis.closed
    if not broken:
        assert redis.keys == keep and redis.rewrites == 1
