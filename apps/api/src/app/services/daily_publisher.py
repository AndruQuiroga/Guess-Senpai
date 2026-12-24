"""Publish each day's set shortly after 00:00 UTC, without waiting for a visitor."""
from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from fastapi import FastAPI

from ..core.config import settings
from ..core.database import get_session_factory
from ..db.models import DailyPuzzleSet
from ..puzzles import engine
from . import anilist, animethemes, daily_announcement

logger = logging.getLogger(__name__)

# A stored set is permanent, so while AnimeThemes is down give it this long to
# recover before storing the day without Guess the Opening. A player who asks
# first still gets the set at once.
OPENINGS_WAIT = timedelta(minutes=15)
# How long a day may be missing before `/health/daily` reports a failure.
MISSING_GRACE = timedelta(minutes=30)
RETRY_SECONDS = 180.0
# Look again at least this often, so a clock change cannot cost a day.
MAX_SLEEP_SECONDS = 3600.0
RATE_LIMIT_PATIENCE_SECONDS = 60.0


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


async def is_published(day: date) -> bool:
    async with get_session_factory()() as session:
        return await session.get(DailyPuzzleSet, day) is not None


def is_overdue(now: datetime) -> bool:
    """Whether a set still missing at `now` is a fault rather than a build in progress."""
    return now - _midnight(now.date()) >= MISSING_GRACE


async def _openings_available() -> bool:
    try:
        await animethemes.search_anime("Naruto")
    except animethemes.AnimeThemesError:
        return False
    return True


async def publish_if_missing(now: Optional[datetime] = None) -> float:
    """Publish the current day if needed; return the seconds until the next look."""
    now = now or datetime.now(timezone.utc)
    day = now.date()
    try:
        if not await is_published(day):
            openings = settings.animethemes_enabled
            if openings and now - _midnight(day) < OPENINGS_WAIT and not await _openings_available():
                logger.warning("Holding %s back: AnimeThemes is not answering", day)
                return RETRY_SECONDS
            with anilist.rate_limit_patience(RATE_LIMIT_PATIENCE_SECONDS):
                await engine.publish_once(day, include_guess_opening=openings)
    except Exception:
        logger.warning("Could not publish %s; trying again in %.0fs", day, RETRY_SECONDS, exc_info=True)
        return RETRY_SECONDS
    until_next_day = (_midnight(day + timedelta(days=1)) - datetime.now(timezone.utc)).total_seconds()
    return min(MAX_SLEEP_SECONDS, max(1.0, until_next_day + 1.0))


async def look() -> float:
    """Publish, then announce the day whoever published it; return the seconds until the next look."""
    wait = await publish_if_missing()
    retry = await daily_announcement.announce_today()
    return wait if retry is None else min(wait, retry)


async def run() -> None:
    while True:
        await asyncio.sleep(await look())


_task: Optional["asyncio.Task[None]"] = None


async def start() -> None:
    """Start in the background: a slow upstream must not hold up the API."""
    global _task
    if settings.daily_publisher_enabled and _task is None:
        _task = asyncio.create_task(run())


async def stop() -> None:
    global _task
    task, _task = _task, None
    if task is not None:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


def register_publisher_startup(app: FastAPI) -> None:
    app.add_event_handler("startup", start)


def register_publisher_shutdown(app: FastAPI) -> None:
    app.add_event_handler("shutdown", stop)
