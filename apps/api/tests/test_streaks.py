from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, update

from app.core.database import get_session_factory
from app.db.models import DailyCompletion, DailyProgress, DailyPuzzleSet, Streak, User
from app.puzzles.models import DailyProgressPayload, StreakPayload, ensure_utc
from app.routers import puzzles
from app.services.progress import credit_finished_days, load_daily_progress, load_progress_history, merge_daily_progress, store_daily_progress
from app.services.streak import load_streak

USER = 7
DAY = date(2026, 12, 10)
SOLVED = {"completed": True}
GAVE_UP = {"gaveUp": True, "guesses": ["Naruto"]}


def _at(day: date, hours: float = 12) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc) + timedelta(hours=hours)


def _day(offset: int) -> date:
    return DAY + timedelta(days=offset)


async def _publish(*days: date, late: bool = False, content: dict | None = None) -> None:
    async with get_session_factory()() as session:
        for day in days:
            session.add(
                DailyPuzzleSet(
                    puzzle_date=day,
                    reset_at=_at(day, 24),
                    rules_version="4",
                    content=content or {},
                    available_modes=["anidle"],
                    # Exactly at the reset is already an archive backfill.
                    published_at=_at(day, 24 if late else 0),
                )
            )
        await session.commit()


async def _play(day: date, game: dict | None = None, *, now: datetime | None = None, **identity) -> None:
    payload = DailyProgressPayload.model_validate(
        {
            "date": day,
            "puzzle_id": f"daily:{day}",
            "rules_version": "4",
            "progress": {"redacted_synopsis": game or SOLVED},
            **identity,
        }
    )
    await merge_daily_progress(USER, payload, now=now or _at(day))


async def _completions() -> list[DailyCompletion]:
    async with get_session_factory()() as session:
        return list((await session.scalars(select(DailyCompletion).order_by(DailyCompletion.puzzle_date))).all())


@pytest.mark.asyncio
async def test_no_plays_and_an_old_stored_streak_give_zero() -> None:
    await _publish(DAY)
    async with get_session_factory()() as session:
        session.add(User(id=USER))
        session.add(Streak(user_id=USER, count=40, last_completed=DAY))
        await session.commit()
    assert await load_streak(USER, _at(DAY)) == StreakPayload()


@pytest.mark.asyncio
async def test_days_in_a_row_count_and_today_is_not_missed_until_it_is_over() -> None:
    await _publish(*(_day(i) for i in range(4)))
    for i in (0, 1, 2):
        await _play(_day(i))
    assert await load_streak(USER, _at(_day(2))) == StreakPayload(count=3, last_completed=_day(2), played_today=True)
    assert await load_streak(USER, _at(_day(3))) == StreakPayload(count=3, last_completed=_day(2))
    await _publish(_day(4))
    assert await load_streak(USER, _at(_day(4))) == StreakPayload(count=0, last_completed=_day(2))
    await _play(_day(4))
    assert (await load_streak(USER, _at(_day(4)))).count == 1


@pytest.mark.asyncio
async def test_outage_gap_and_its_late_backfill_neither_break_nor_extend() -> None:
    await _publish(_day(0), _day(3))
    await _play(_day(0))
    await _play(_day(3))
    assert (await load_streak(USER, _at(_day(3)))).count == 2

    await _publish(_day(1), _day(2), late=True)
    assert (await load_streak(USER, _at(_day(3)))).count == 2
    # Finishing a backfilled day within its grace still adds nothing.
    await _play(_day(2), now=_at(_day(3), 2))
    assert (await load_streak(USER, _at(_day(3)))).count == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(("late", "count"), [(timedelta(seconds=-1), 1), (timedelta(0), 0)])
async def test_late_sync_counts_for_twelve_hours(late: timedelta, count: int) -> None:
    await _publish(DAY)
    now = _at(DAY, 36) + late
    await _play(DAY, now=now)
    assert (await load_streak(USER, now)).count == count


@pytest.mark.asyncio
async def test_archive_replay_does_not_count() -> None:
    await _publish(*(_day(i) for i in range(6)))
    await _play(_day(0), now=_at(_day(5)))
    assert await _completions() == []


@pytest.mark.asyncio
async def test_first_completion_is_never_changed_or_duplicated() -> None:
    await _publish(DAY)
    await _play(DAY, now=_at(DAY, 1))
    await _play(DAY, now=_at(DAY, 20))
    [row] = await _completions()
    assert ensure_utc(row.first_completed_at) == _at(DAY, 1)


@pytest.mark.asyncio
async def test_reseed_and_new_rules_keep_the_day() -> None:
    await _publish(DAY)
    await _play(DAY)
    async with get_session_factory()() as session:
        row = await session.get(DailyPuzzleSet, DAY)
        row.content = {"revision": "b"}
        row.rules_version = "5"
        await session.commit()
    # The new set starts unplayed, which replaces the saved progress.
    await _play(DAY, {"guesses": ["Bleach"]}, puzzle_id=f"daily:{DAY}:b", rules_version="5")
    assert await load_streak(USER, _at(DAY)) == StreakPayload(count=1, last_completed=DAY, played_today=True)


@pytest.mark.asyncio
async def test_giving_up_or_running_out_counts_but_an_open_game_does_not() -> None:
    await _publish(_day(0), _day(1))
    await _play(_day(0), {"guesses": ["Naruto"]})
    assert await _completions() == []
    await _play(_day(0), GAVE_UP)
    await _play(_day(1), {"anidleHistory": [{"guess": "Naruto"}], "attemptLimit": 1})
    assert (await load_streak(USER, _at(_day(1)))).count == 2


@pytest.mark.asyncio
async def test_progress_without_a_puzzle_id_or_a_set_does_not_count() -> None:
    await _play(_day(1))
    await _publish(_day(0))
    await _play(_day(0), puzzle_id=None)
    assert await _completions() == []


@pytest.fixture
def signed_in(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Cookie value "token" belongs to USER; any other request is a guest."""

    class Manager:
        async def get_session(self, token: str):
            return SimpleNamespace(user_id=USER, username="senpai") if token == "token" else None

    async def manager() -> Manager:
        return Manager()

    monkeypatch.setattr(puzzles, "get_session_manager", manager)
    return {"Cookie": "guesssenpai_session=token"}


def _client() -> AsyncClient:
    app = FastAPI()
    app.include_router(puzzles.router, prefix="/puzzles")
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_streak_route_ignores_guests_and_cannot_be_written(signed_in: dict) -> None:
    today = datetime.now(timezone.utc).date()
    await _publish(today)
    body = {
        "date": today.isoformat(),
        "puzzle_id": f"daily:{today}",
        "rules_version": "4",
        "progress": {"anidle": GAVE_UP},
    }
    async with _client() as client:
        assert (await client.put("/puzzles/progress", json=body)).status_code == 200
        assert await _completions() == []
        assert (await client.get("/puzzles/streak")).status_code == 401

        assert (await client.put("/puzzles/progress", json=body, headers=signed_in)).status_code == 200
        expected = {"count": 1, "last_completed": today.isoformat(), "played_today": True}
        assert (await client.get("/puzzles/streak", headers=signed_in)).json() == expected
        assert (await client.put("/puzzles/streak", json={"count": 99}, headers=signed_in)).status_code == 405

        stats = (await client.get("/puzzles/stats", headers=signed_in)).json()
        assert stats["streak"] == expected
        assert stats["completed_games"] == 1


@pytest.mark.asyncio
async def test_availability_for_a_day() -> None:
    today = datetime.now(timezone.utc).date()
    past = today - timedelta(days=3)
    tomorrow = today + timedelta(days=1)
    await _publish(past, content={"revision": "b", "games": {"anidle": {"answer": "Secret"}}})
    await _publish(tomorrow)
    async with _client() as client:
        response = await client.get("/puzzles/availability", params={"d": past.isoformat()})
        assert response.status_code == 200
        assert response.json() == {
            "date": past.isoformat(),
            "reset_at": f"{past + timedelta(days=1)}T00:00:00Z",
            "published": True,
            "available_modes": ["anidle"],
            "guess_the_opening_enabled": False,
            "puzzle_id": f"daily:{past}:b",
            "rules_version": "4",
            "round_max_points": {"anidle": [3000]},
        }

        async def status(day: object) -> int:
            return (await client.get("/puzzles/availability", params={"d": str(day)})).status_code

        assert await status("nonsense") == 400
        assert await status(tomorrow) == 400
        assert await status(today - timedelta(days=1)) == 404
        unpublished = (await client.get("/puzzles/availability", params={"d": today.isoformat()})).json()
        assert unpublished == (await client.get("/puzzles/availability")).json()
        assert unpublished["published"] is False


@pytest.mark.asyncio
async def test_future_days_stay_out_of_archive_and_progress(signed_in: dict) -> None:
    today = datetime.now(timezone.utc).date()
    tomorrow = today + timedelta(days=1)
    await _publish(today, tomorrow)
    body = {
        "date": tomorrow.isoformat(),
        "puzzle_id": f"daily:{tomorrow}",
        "rules_version": "4",
        "progress": {"anidle": SOLVED},
    }
    await store_daily_progress(USER, DailyProgressPayload.model_validate(body))
    assert await load_progress_history(USER) == []
    async with _client() as client:
        assert (await client.get("/puzzles/archive")).json() == {"dates": [today.isoformat()]}
        assert (await client.put("/puzzles/progress", json=body, headers=signed_in)).status_code == 409
        query = {"d": tomorrow.isoformat(), "account_user_id": USER}
        saved = (await client.get("/puzzles/progress", params=query, headers=signed_in)).json()
        assert saved["progress"] == {}
        assert saved["account_user_id"] == USER


@pytest.mark.asyncio
async def test_days_finished_under_a_release_without_completions_are_credited_once() -> None:
    await _publish(*(_day(i) for i in range(4)))
    await _play(_day(0))
    await _play(_day(1), GAVE_UP)
    await _play(_day(2), {"guesses": ["Naruto"]})
    await _play(_day(3))
    async with get_session_factory()() as session:
        await session.execute(delete(DailyCompletion))
        for i in range(4):
            # The last day was only sent from the archive, long after its end.
            await session.execute(
                update(DailyProgress)
                .where(DailyProgress.puzzle_date == _day(i))
                .values(updated_at=_at(_day(i), 12 if i < 3 else 40))
            )
        await session.commit()
    assert await credit_finished_days() == 2
    assert [row.puzzle_date for row in await _completions()] == [_day(0), _day(1)]
    assert await credit_finished_days() == 0


def _anidle(guesses: int, limit: int, **extra) -> dict:
    names = [f"g{i}" for i in range(guesses)]
    return {
        "anidle": {
            "guesses": names,
            "anidleHistory": [{"guess": name} for name in names],
            "attemptLimit": limit,
            **extra,
        }
    }


@pytest.mark.asyncio
async def test_a_stale_copy_replaces_neither_clues_nor_guesses_past_an_old_budget() -> None:
    await _publish(DAY)
    for progress in (
        _anidle(8, 8), _anidle(12, 20), _anidle(8, 8), _anidle(12, 20, anidleHints=["genres"]), _anidle(12, 20)
    ):
        await _play(DAY, progress=progress)
    saved = (await load_daily_progress(USER, DAY)).progress["anidle"]
    assert len(saved.guesses) == 12 and saved.anidle_hints == ["genres"]
