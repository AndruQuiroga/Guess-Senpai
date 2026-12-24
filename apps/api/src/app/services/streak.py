"""Daily streaks, worked out from recorded completions.

A completion is written once, when the server first receives a finished game for
a day (see `record_completion`). The streak is always computed from those rows,
so clients cannot set it and later rule changes cannot take it away.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import and_, select
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.database import get_session_factory
from ..db.models import DailyCompletion, DailyPuzzleSet
from ..puzzles.models import StreakPayload, ensure_utc

# A game finished around the reset may only reach the server later.
COMPLETION_GRACE = timedelta(hours=12)


async def record_completion(session: AsyncSession, user_id: int, day: date, now: datetime) -> bool:
    """Record that `user_id` finished a game of `day`, if `now` is still in time.

    Part of the caller's transaction. An existing row is left exactly as it is,
    also when two requests arrive at once. Returns whether the day counts.
    """
    reset_at = await session.scalar(select(DailyPuzzleSet.reset_at).where(DailyPuzzleSet.puzzle_date == day))
    if reset_at is None or now >= ensure_utc(reset_at) + COMPLETION_GRACE:
        return False
    insert = postgresql_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert
    await session.execute(
        insert(DailyCompletion)
        .values(user_id=user_id, puzzle_date=day, first_completed_at=now)
        .on_conflict_do_nothing(index_elements=[DailyCompletion.user_id, DailyCompletion.puzzle_date])
    )
    return True


async def load_streak(user_id: int, now: Optional[datetime] = None) -> StreakPayload:
    """Count the days in a row on which the player finished a game.

    Only days whose set was out before the day ended matter: days without a set
    and archive backfills are skipped. Today does not break the streak until it
    is over.
    """
    today = (now or datetime.now(timezone.utc)).date()
    statement = (
        select(
            DailyPuzzleSet.puzzle_date,
            DailyPuzzleSet.published_at,
            DailyPuzzleSet.reset_at,
            DailyCompletion.user_id,
        )
        .outerjoin(
            DailyCompletion,
            and_(DailyCompletion.puzzle_date == DailyPuzzleSet.puzzle_date, DailyCompletion.user_id == user_id),
        )
        .where(DailyPuzzleSet.puzzle_date <= today)
        .order_by(DailyPuzzleSet.puzzle_date.desc())
    )
    async with get_session_factory()() as session:
        rows = (await session.execute(statement)).all()

    count = 0
    last_completed: Optional[date] = None
    broken = False
    for day, published_at, reset_at, completed_by in rows:
        if ensure_utc(published_at) >= ensure_utc(reset_at):
            continue
        if completed_by is None:
            broken = broken or day != today
            continue
        last_completed = last_completed or day
        if broken:
            break
        count += 1
    return StreakPayload(count=count, last_completed=last_completed, played_today=last_completed == today)
