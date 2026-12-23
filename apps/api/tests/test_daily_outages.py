"""`GET /puzzles/today` while the services it depends on are failing."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi import FastAPI

from app.core.database import get_session_factory
from app.db.models import DailyPuzzleSet
from app.puzzles import backfill, engine
from app.routers import puzzles
from app.services import animethemes, anilist, cache
from test_puzzles_engine import _media_with_character


@pytest.fixture
def pool(monkeypatch):
    """A complete popularity ranking; everything below AniList's client is real."""
    media = [_media_with_character(2000 + i, f"Fixture {i}", 1000 - i) for i in range(48)]

    async def popular(**kwargs):
        return media

    monkeypatch.setattr(puzzles.settings, "redis_url", None)
    monkeypatch.setattr(anilist, "fetch_popular_pool", popular)
    return media


async def _get(path: str) -> httpx.Response:
    app = FastAPI()
    app.include_router(puzzles.router, prefix="/puzzles")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path)


def _themes(monkeypatch, handler):
    calls = []

    async def send(path, params):
        calls.append(path)
        result = handler(path)
        if asyncio.iscoroutine(result):
            result = await result
        result.request = httpx.Request("GET", f"{animethemes.BASE_URL}{path}")
        return result

    monkeypatch.setattr(animethemes, "_send", send)
    return calls


def _working_themes(path: str) -> httpx.Response:
    if path == "/search/":
        return httpx.Response(200, json={"search": {"anime": [{"id": 1, "slug": "show", "name": "Show"}]}})
    resources = [{"site": "AniList", "external_id": 2000 + i} for i in range(48)]
    videos = [{"link": "https://example.test/op.webm", "audio": {"link": "https://example.test/op.ogg"}}]
    themes = [{"type": "OP", "slug": "OP1", "animethemeentries": [{"videos": videos}]}]
    return httpx.Response(200, json={"anime": {"resources": resources, "animethemes": themes}})


def _refused(path: str) -> httpx.Response:
    raise httpx.ConnectError("connection refused")


async def _stored(day):
    async with get_session_factory()() as session:
        return await session.get(DailyPuzzleSet, day)


def _today():
    return datetime.now(timezone.utc).date()


@pytest.mark.asyncio
async def test_today_includes_openings_when_animethemes_works(pool, monkeypatch):
    _themes(monkeypatch, _working_themes)
    response = await _get("/puzzles/today")
    assert response.status_code == 200, response.text
    assert response.json()["guess_the_opening_enabled"] is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure",
    [
        lambda path: httpx.Response(503, text="Service Unavailable"),
        lambda path: httpx.Response(200, text="<html>maintenance</html>"),
        lambda path: httpx.Response(200, json={"message": "maintenance"}),
        _refused,
    ],
    ids=["503", "not-json", "unknown-shape", "refused"],
)
async def test_today_publishes_without_openings_when_animethemes_fails(pool, monkeypatch, failure):
    calls = _themes(monkeypatch, failure)
    response = await _get("/puzzles/today")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["guess_the_opening_enabled"] is False
    assert body["available_modes"] == [
        "anidle", "poster_zoomed", "redacted_synopsis", "character_silhouette", "poster_modified",
    ]
    assert await _stored(_today()) is not None
    # One failure is enough to stop asking, and it is not remembered as
    # "this anime has no opening".
    assert len(calls) == 1
    store = (await cache.get_cache(None))._store
    assert not [key for key in store if key.startswith("animethemes:")]


@pytest.mark.asyncio
async def test_today_does_not_wait_for_a_hanging_animethemes(pool, monkeypatch):
    async def hang():
        await asyncio.sleep(3600)

    _themes(monkeypatch, lambda path: hang())
    monkeypatch.setattr(engine, "OPENING_BUDGET_SECONDS", 0.05)
    response = await asyncio.wait_for(_get("/puzzles/today"), timeout=10)
    assert response.status_code == 200, response.text
    assert response.json()["guess_the_opening_enabled"] is False


@pytest.mark.asyncio
async def test_missing_animethemes_page_only_skips_that_result(monkeypatch):
    def handler(path):
        if path == "/search/":
            return httpx.Response(200, json={"search": {"anime": [
                {"id": 1, "slug": "gone", "name": "Show"}, {"id": 2, "slug": "show", "name": "Show"},
            ]}})
        return httpx.Response(404) if path.endswith("gone") else _working_themes(path)

    _themes(monkeypatch, handler)
    clip = await animethemes.find_opening_clip(["Gone"], anilist_id=2000)
    assert clip is not None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("error", "retry_after"),
    [
        (anilist.AniListError("upstream down"), "60"),
        (anilist.AniListRateLimited(100.2), "101"),
        (anilist.AniListRateLimited(2), "30"),
        (httpx.ConnectError("refused"), "60"),
        # Generation problems are ours, never the player's bad request.
        (ValueError("not enough characters"), "60"),
        (LookupError("no such anime"), "60"),
    ],
    ids=["error", "rate-limited", "short-wait", "refused", "value-error", "lookup-error"],
)
async def test_today_is_temporarily_unavailable_when_it_cannot_be_built(monkeypatch, error, retry_after):
    async def failing(**kwargs):
        raise error

    monkeypatch.setattr(puzzles.settings, "redis_url", None)
    monkeypatch.setattr(anilist, "fetch_popular_pool", failing)
    response = await _get("/puzzles/today")
    assert response.status_code == 503
    assert response.headers["retry-after"] == retry_after
    assert str(error) not in response.text
    assert await _stored(_today()) is None


@pytest.mark.asyncio
async def test_today_recovers_after_a_failed_build(pool, monkeypatch):
    working = anilist.fetch_popular_pool

    async def failing(**kwargs):
        raise anilist.AniListError("upstream down")

    monkeypatch.setattr(anilist, "fetch_popular_pool", failing)
    assert (await _get("/puzzles/today")).status_code == 503
    monkeypatch.setattr(anilist, "fetch_popular_pool", working)
    assert (await _get("/puzzles/today")).status_code == 200


@pytest.mark.asyncio
async def test_other_days_keep_their_client_errors(pool):
    today = _today()
    assert (await _get(f"/puzzles/today?d={today - timedelta(days=1)}")).status_code == 404
    assert (await _get(f"/puzzles/today?d={today + timedelta(days=1)}")).status_code == 400


@pytest.mark.asyncio
async def test_simultaneous_visitors_share_one_build_even_if_one_leaves(pool, monkeypatch):
    builds = []
    release = asyncio.Event()
    assemble = engine._assemble_daily_puzzle

    async def slow(*args, **kwargs):
        builds.append(1)
        await release.wait()
        return await assemble(*args, **kwargs)

    monkeypatch.setattr(engine, "_assemble_daily_puzzle", slow)
    visitors = [asyncio.create_task(engine.get_daily_puzzle(_today())) for _ in range(3)]
    while not builds:
        await asyncio.sleep(0.01)
    visitors[0].cancel()
    release.set()
    results = await asyncio.gather(*visitors, return_exceptions=True)
    assert isinstance(results[0], asyncio.CancelledError)
    assert results[1].puzzle_id == results[2].puzzle_id
    assert builds == [1]
    assert engine._builds == {}


@pytest.mark.asyncio
async def test_backfill_waits_for_openings_instead_of_storing_a_day_without_them(pool, monkeypatch):
    today = _today()
    _themes(monkeypatch, lambda path: httpx.Response(503))
    options = {"today": today, "pause_seconds": 0, "retries": 1, "retry_wait_seconds": 0}
    assert await backfill.backfill(1, **options) == []
    assert await _stored(today - timedelta(days=1)) is None

    _themes(monkeypatch, _working_themes)
    assert await backfill.backfill(1, **options) == [today - timedelta(days=1)]
    assert "guess_the_opening" in (await _stored(today - timedelta(days=1))).available_modes


@pytest.mark.asyncio
async def test_reseed_keeps_the_existing_set_when_openings_cannot_be_looked_up(pool, monkeypatch):
    today = _today()
    _themes(monkeypatch, _working_themes)
    original = await engine.publish_daily_puzzle(today, include_guess_opening=True)
    # Fresh cache: the reseed has to look its clips up again.
    monkeypatch.setattr(cache, "_cache", None)
    _themes(monkeypatch, lambda path: httpx.Response(503))
    with pytest.raises(animethemes.AnimeThemesError):
        await backfill.reseed(today, "again")
    assert (await engine.get_daily_puzzle(today)).puzzle_id == original.puzzle_id


@pytest.mark.asyncio
async def test_popularity_pages_are_never_requested_in_a_burst(monkeypatch):
    """AniList rejects a burst of pages, so a cold build must not send one."""
    from test_anilist_efficiency import UNIVERSE

    entry = next(iter(UNIVERSE.values()))
    active, peak, pages = 0, 0, []

    async def send(body, headers):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0)
        active -= 1
        page = body["variables"]["page"]
        pages.append(page)
        info = {"total": 5000, "currentPage": page, "hasNextPage": True}
        return httpx.Response(
            200, json={"data": {"Page": {"pageInfo": info, "media": [entry]}}},
            request=httpx.Request("POST", anilist.ANILIST_GQL),
        )

    monkeypatch.setattr(anilist, "_send", send)
    await anilist.fetch_popular_pool(pages=engine.POPULAR_POOL_PAGES)
    assert pages == list(range(1, engine.POPULAR_POOL_PAGES + 1))
    assert peak == 1
