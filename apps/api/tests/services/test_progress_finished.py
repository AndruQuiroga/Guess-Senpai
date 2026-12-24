from __future__ import annotations

import asyncio
from datetime import date

from app.core.database import get_session_factory
from app.db.models import User
from app.puzzles.models import DailyProgressPayload, GameProgressPayload
from app.services.progress import load_daily_progress, merge_daily_progress

DAY = date(2026, 12, 24)


def _payload(**anidle) -> DailyProgressPayload:
    return DailyProgressPayload.model_validate(
        {"date": DAY, "puzzle_id": "daily:x", "rules_version": "4", "progress": {"anidle": anidle}}
    )


def test_finished_means_solved_out_of_guesses_or_given_up() -> None:
    history = [{"guess": "Naruto"}, {"guess": "Bleach"}]
    finished = lambda **values: GameProgressPayload.model_validate(values).is_finished  # noqa: E731
    assert finished(completed=True)
    assert finished(gaveUp=True)
    assert finished(anidleHistory=history, attemptLimit=2)
    assert not finished(anidleHistory=history, attemptLimit=3)


def test_giving_up_survives_a_round_trip_and_a_stale_device() -> None:
    async def run() -> None:
        async with get_session_factory()() as session:
            session.add(User(id=1, username="senpai"))
            await session.commit()
        await merge_daily_progress(1, _payload(guesses=["Naruto"], gaveUp=True))
        await merge_daily_progress(1, _payload(guesses=["Naruto", "Bleach"]))
        loaded = await load_daily_progress(1, DAY, "daily:x", "4")
        assert loaded.model_dump(mode="json", by_alias=True)["progress"]["anidle"]["gaveUp"] is True

    asyncio.run(run())
