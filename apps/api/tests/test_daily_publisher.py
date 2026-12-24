"""The set appears without a visitor, and monitoring notices when it does not."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi import FastAPI

from app.puzzles import engine
from app.routers import health
from app.services import anilist, daily_publisher
from test_daily_outages import _get, _refused, _stored, _themes, _today, _working_themes, pool  # noqa: F401


def _at(minutes: float) -> datetime:
    return datetime.combine(_today(), datetime.min.time(), tzinfo=timezone.utc) + timedelta(minutes=minutes)


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(daily_publisher.settings, "animethemes_enabled", True)


@pytest.mark.asyncio
async def test_publishes_without_a_visitor_then_sleeps(pool, monkeypatch):  # noqa: F811
    _themes(monkeypatch, _working_themes)
    assert not await daily_publisher.is_published(_today())
    wait = await daily_publisher.publish_if_missing(_at(0.1))
    assert 0 < wait <= daily_publisher.MAX_SLEEP_SECONDS
    assert "guess_the_opening" in (await _stored(_today())).available_modes


@pytest.mark.asyncio
async def test_waits_for_openings_then_publishes_without_them(pool, monkeypatch):  # noqa: F811
    _themes(monkeypatch, _refused)
    assert await daily_publisher.publish_if_missing(_at(1)) == daily_publisher.RETRY_SECONDS
    assert await _stored(_today()) is None
    await daily_publisher.publish_if_missing(_at(15))
    stored = await _stored(_today())
    assert stored is not None and "guess_the_opening" not in stored.available_modes


@pytest.mark.asyncio
async def test_a_published_day_is_left_alone(pool, monkeypatch):  # noqa: F811
    _themes(monkeypatch, _working_themes)
    await daily_publisher.publish_if_missing(_at(1))

    async def forbidden(*args, **kwargs):
        raise AssertionError("must not build a published day again")

    monkeypatch.setattr(engine, "publish_once", forbidden)
    assert await daily_publisher.publish_if_missing(_at(2)) != daily_publisher.RETRY_SECONDS


@pytest.mark.asyncio
async def test_retries_while_anilist_is_down(monkeypatch):
    async def down(**kwargs):
        raise anilist.AniListError("synthetic outage")

    monkeypatch.setattr(anilist, "fetch_popular_pool", down)
    assert await daily_publisher.publish_if_missing(_at(60)) == daily_publisher.RETRY_SECONDS
    assert await _stored(_today()) is None


@pytest.mark.asyncio
async def test_a_visitor_shares_the_publishers_build(pool, monkeypatch):  # noqa: F811
    calls = []
    real = engine.publish_daily_puzzle

    async def counted(day, **kwargs):
        calls.append(kwargs["require_openings"])
        await asyncio.sleep(0.05)
        return await real(day, **kwargs)

    monkeypatch.setattr(engine, "publish_daily_puzzle", counted)
    _themes(monkeypatch, _working_themes)
    publisher = asyncio.create_task(daily_publisher.publish_if_missing(_at(1)))
    await asyncio.sleep(0.02)
    response = await _get("/puzzles/today")
    await publisher
    assert response.status_code == 200 and calls == [True]


@pytest.mark.asyncio
@pytest.mark.parametrize("hangs", [False, True])
async def test_a_visitor_never_waits_for_openings(pool, monkeypatch, hangs):  # noqa: F811
    monkeypatch.setattr(engine, "OPENING_BUDGET_SECONDS", 0.2)

    def themes(path):
        if not hangs:
            return _refused(path)

        async def hang():
            await asyncio.sleep(30)

        return hang()

    _themes(monkeypatch, themes)
    publisher = asyncio.create_task(daily_publisher.publish_if_missing(_at(1)))
    await asyncio.sleep(0.02)
    response = await asyncio.wait_for(_get("/puzzles/today"), timeout=10)
    publisher.cancel()
    await asyncio.gather(publisher, return_exceptions=True)
    assert response.status_code == 200
    assert "guess_the_opening" not in response.json()["available_modes"]
    for task in list(engine._builds.values()):
        task.cancel()


@pytest.mark.asyncio
async def test_start_and_stop(monkeypatch):
    looked = asyncio.Event()

    async def look():
        looked.set()
        return 3600.0

    monkeypatch.setattr(daily_publisher, "publish_if_missing", look)
    monkeypatch.setattr(daily_publisher.settings, "daily_publisher_enabled", False)
    await daily_publisher.start()
    assert daily_publisher._task is None
    monkeypatch.setattr(daily_publisher.settings, "daily_publisher_enabled", True)
    await daily_publisher.start()
    await asyncio.wait_for(looked.wait(), timeout=2)
    await daily_publisher.stop()
    assert daily_publisher._task is None


async def _health(monkeypatch, now: datetime) -> httpx.Response:
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now

    monkeypatch.setattr(health, "datetime", Clock)
    app = FastAPI()
    app.include_router(health.router, prefix="/health")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        return await client.get("/health/daily")


@pytest.mark.asyncio
async def test_monitoring_fails_only_once_the_set_is_late(pool, monkeypatch):  # noqa: F811
    early = await _health(monkeypatch, _at(29))
    assert early.status_code == 200 and early.json()["published"] is False
    late = await _health(monkeypatch, _at(30))
    assert late.status_code == 503 and _today().isoformat() in late.json()["detail"]
    await daily_publisher.publish_if_missing(_at(20))
    assert (await _health(monkeypatch, _at(31))).json() == {"date": _today().isoformat(), "published": True}
