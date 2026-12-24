"""Tell a Discord channel, once a day, that today's set is live.

The day is claimed in the database before posting, so restarts and parallel
workers cannot post it twice. When it is unclear whether Discord took the
message, the day stays claimed: a missing post is better than a repeated one.
"""
from __future__ import annotations

import asyncio
import logging
import math
from contextvars import ContextVar
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, Optional

import httpx
from sqlalchemy import update

from ..core.config import settings
from ..core.database import get_session_factory
from ..db.models import DailyPuzzleSet

logger = logging.getLogger(__name__)

# After this the day is old news, so a late start stays quiet.
ANNOUNCE_WINDOW = timedelta(hours=2)
RETRY_SECONDS = 180.0
MIN_RETRY_SECONDS = 5.0
# If Discord asks for a longer pause than this, skip the day.
MAX_RATE_LIMIT_SECONDS = 1800.0
SEND_LIMIT_SECONDS = 20.0

# Failures that happen before the message leaves this machine.
_NOT_SENT = (
    httpx.InvalidURL,
    httpx.UnsupportedProtocol,
    httpx.LocalProtocolError,
    httpx.ProxyError,
    httpx.ConnectError,
    httpx.ConnectTimeout,
    httpx.PoolTimeout,
)

_transport: Optional[httpx.AsyncBaseTransport] = None  # replaced in tests
_posting: ContextVar[bool] = ContextVar("posting_daily_announcement", default=False)


def _hide_webhook(record: logging.LogRecord) -> bool:
    """httpx logs every request's full URL, and the webhook URL is a secret."""
    return not _posting.get()


logging.getLogger("httpx").addFilter(_hide_webhook)


class _NotAccepted(Exception):
    """Discord certainly did not take the message. The text is safe to log."""

    def __init__(self, reason: str, retry_after: float = RETRY_SECONDS) -> None:
        super().__init__(reason)
        self.retry_after = retry_after


def _message(day: date, site_url: str) -> Dict[str, Any]:
    return {
        "content": (
            f"GuessSenpai for {day:%A}, {day.day} {day:%B} is live!\n"
            f"Play today's Anidle and Poster Zoomed: {site_url}"
        ),
        "allowed_mentions": {"parse": []},
    }


def _retry_after(response: httpx.Response) -> float:
    try:
        seconds = float(response.json()["retry_after"])
    except (ValueError, TypeError, KeyError):
        try:
            seconds = float(response.headers["Retry-After"])
        except (ValueError, KeyError):
            return RETRY_SECONDS
    return max(MIN_RETRY_SECONDS, seconds) if math.isfinite(seconds) else RETRY_SECONDS


async def _post(webhook_url: str, payload: Dict[str, Any]) -> int:
    """Send the message and return the HTTP status; raise `_NotAccepted` if it surely failed."""
    token = _posting.set(True)
    try:
        # With `wait`, Discord answers only once the message is saved.
        url = httpx.URL(webhook_url).copy_set_param("wait", "true")
        async with asyncio.timeout(SEND_LIMIT_SECONDS):
            async with httpx.AsyncClient(timeout=10.0, transport=_transport) as client:
                response = await client.post(url, json=payload)
    except _NOT_SENT as exc:
        raise _NotAccepted(type(exc).__name__) from None
    finally:
        _posting.reset(token)
    if response.status_code == 429:
        raise _NotAccepted("HTTP 429", _retry_after(response))
    if 300 <= response.status_code < 500:
        raise _NotAccepted(f"HTTP {response.status_code}")
    return response.status_code


async def _claim(day: date, now: datetime) -> bool:
    """Take the day's one announcement; false if there is no set or it is already taken."""
    async with get_session_factory()() as session:
        result = await session.execute(
            update(DailyPuzzleSet)
            .where(DailyPuzzleSet.puzzle_date == day, DailyPuzzleSet.announced_at.is_(None))
            .values(announced_at=now)
        )
        await session.commit()
        return result.rowcount == 1


async def _release(day: date) -> None:
    async with get_session_factory()() as session:
        await session.execute(
            update(DailyPuzzleSet).where(DailyPuzzleSet.puzzle_date == day).values(announced_at=None)
        )
        await session.commit()


async def announce_today(now: Optional[datetime] = None) -> Optional[float]:
    """Post today's set if that is still due; return the seconds until a retry, if one is needed.

    Never raises, and never logs an upstream error's own text, which can hold the webhook URL.
    """
    webhook_url = settings.discord_daily_webhook_url.get_secret_value().strip()
    if not webhook_url:
        return None
    now = now or datetime.now(timezone.utc)
    day = now.date()
    if now - datetime.combine(day, time.min, tzinfo=timezone.utc) > ANNOUNCE_WINDOW:
        return None
    if settings.frontend_base_url is None:
        logger.warning("Not announcing %s: FRONTEND_BASE_URL is not set", day)
        return None
    try:
        if not await _claim(day, now):
            return None
    except Exception as exc:
        logger.warning("Could not claim the announcement of %s (%s)", day, type(exc).__name__)
        return RETRY_SECONDS
    try:
        status = await _post(webhook_url, _message(day, str(settings.frontend_base_url).rstrip("/")))
    except _NotAccepted as exc:
        if exc.retry_after > MAX_RATE_LIMIT_SECONDS:
            logger.warning("Not announcing %s: Discord asked to wait %.0fs", day, exc.retry_after)
            return None
        try:
            await _release(day)
        except Exception as release_error:
            logger.warning("Could not release the announcement of %s (%s)", day, type(release_error).__name__)
            return None
        logger.warning("Could not announce %s (%s); trying again in %.0fs", day, exc, exc.retry_after)
        return exc.retry_after
    except Exception as exc:
        logger.warning("Unclear whether %s was announced (%s); not posting again", day, type(exc).__name__)
        return None
    if status >= 500:
        logger.warning("Unclear whether %s was announced (HTTP %s); not posting again", day, status)
    else:
        logger.info("Announced %s on Discord", day)
    return None
