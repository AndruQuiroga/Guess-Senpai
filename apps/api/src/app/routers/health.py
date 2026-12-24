from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import text
from redis.asyncio import Redis

from ..core.config import settings
from ..core.database import get_engine
from ..services import daily_publisher


router = APIRouter()


@router.get("/live", response_model=dict)
async def live() -> dict:
    return {"ok": True}


@router.get("/ready", response_model=dict)
async def ready() -> dict:
    try:
        async with get_engine().connect() as connection:
            await connection.execute(text("SELECT 1"))
        if settings.redis_url:
            client = Redis.from_url(settings.redis_url, socket_connect_timeout=2, socket_timeout=2)
            try:
                await client.ping()
            finally:
                await client.aclose()
    except Exception:
        raise HTTPException(status_code=503, detail="Service dependencies unavailable") from None
    return {"ok": True}


@router.get("/daily", response_model=dict)
async def daily() -> dict:
    """For monitoring: fails once today's set is 30 minutes late. Builds nothing."""
    now = datetime.now(timezone.utc)
    try:
        published = await daily_publisher.is_published(now.date())
    except Exception:
        raise HTTPException(status_code=503, detail="Service dependencies unavailable") from None
    if not published and daily_publisher.is_overdue(now):
        raise HTTPException(status_code=503, detail=f"No daily puzzle published for {now.date().isoformat()}")
    return {"date": now.date().isoformat(), "published": published}
