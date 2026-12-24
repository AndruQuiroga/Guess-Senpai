from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import and_, select, text

from ..core.config import settings
from ..core.database import get_session_factory
from ..db.models import DailyCompletion, DailyProgress, DailyPuzzleSet
from ..puzzles.models import (
    DailyProgressPayload,
    GameProgressPayload,
    ProgressAggregate,
    ProgressHistoryEntry,
    ensure_utc,
)
from .progress_repository import (
    get_daily_progress as repo_get_daily_progress,
    list_daily_progress as repo_list_daily_progress,
    upsert_daily_progress as repo_upsert_daily_progress,
)
from .streak import record_completion


def _deserialize_progress(raw: Any) -> Dict[str, GameProgressPayload]:
    progress: Dict[str, GameProgressPayload] = {}
    if not isinstance(raw, dict):
        return progress
    for key, value in raw.items():
        if key.startswith("_"):
            continue
        if not isinstance(value, dict):
            continue
        try:
            progress[key] = GameProgressPayload.model_validate(value)
            continue
        except Exception:
            pass

        if isinstance(value, GameProgressPayload):
            progress[key] = value
            continue

        fallback_payload: Dict[str, Any] = {}
        if isinstance(value, dict):
            if "completed" in value:
                fallback_payload["completed"] = value.get("completed")
            if "round" in value:
                fallback_payload["round"] = value.get("round")
            if "guesses" in value:
                fallback_payload["guesses"] = value.get("guesses")
            if "rounds" in value:
                fallback_payload["rounds"] = value.get("rounds")
            else:
                for legacy_key in ("round_progress", "rounds_progress"):
                    if legacy_key in value:
                        fallback_payload["rounds"] = value.get(legacy_key)
                        break
            if "anidleHistory" in value:
                fallback_payload["anidleHistory"] = value.get("anidleHistory")
            elif "anidle_history" in value:
                fallback_payload["anidleHistory"] = value.get("anidle_history")
            if "attemptLimit" in value:
                fallback_payload["attemptLimit"] = value.get("attemptLimit")
            if "maxPoints" in value:
                fallback_payload["maxPoints"] = value.get("maxPoints")
            if "hintsRevealed" in value:
                fallback_payload["hintsRevealed"] = value.get("hintsRevealed")
            if "anidleHints" in value:
                fallback_payload["anidleHints"] = value.get("anidleHints")
            if "gaveUp" in value:
                fallback_payload["gaveUp"] = value.get("gaveUp")
        try:
            progress[key] = GameProgressPayload.model_validate(fallback_payload)
        except Exception:
            continue
    return progress


def _summarize_payload(payload: DailyProgressPayload) -> ProgressHistoryEntry:
    total = len(payload.progress)
    completed = sum(1 for progress in payload.progress.values() if progress.is_finished)
    return ProgressHistoryEntry(date=payload.date, completed=completed, total=total)


async def load_daily_progress(user_id: int, day: date, puzzle_id: str | None = None, rules_version: str | None = None) -> DailyProgressPayload:
    session_factory = get_session_factory()
    async with session_factory() as session:
        try:
            record = await repo_get_daily_progress(session, user_id, day)
            await session.commit()
        except Exception:
            await session.rollback()
            raise
    raw = record.progress if record else {}
    if puzzle_id and isinstance(raw, dict) and raw.get("_identity") != {"puzzle_id": puzzle_id, "rules_version": rules_version}:
        raw = {}
    progress = _deserialize_progress(raw)
    return DailyProgressPayload(date=day, puzzle_id=puzzle_id, rules_version=rules_version, progress=progress)


def _progress_rank(value: GameProgressPayload, attempt_limit: int | None = None) -> tuple[int, ...]:
    """How far along a game is. Mirrored by `mergeProgress` in the web app.

    `attempt_limit` is the larger budget of the two records compared: a game
    that ended under an older, smaller budget may since have been played on.
    """
    if attempt_limit and value.attempt_limit:
        value = value.model_copy(update={"attempt_limit": attempt_limit})
    rounds = value.rounds or []
    return (int(value.completed), int(value.is_finished), value.round,
            sum(int(bool(item.completed)) for item in rounds),
            len(value.guesses) + sum(len(item.guesses) for item in rounds),
            # Bought clues cost points, so a copy without them must not win.
            max(len(value.anidle_hints or []), value.hints_revealed or 0) + sum(item.hints or 0 for item in rounds))


def _is_further(first: GameProgressPayload, second: GameProgressPayload) -> bool:
    limit = max(first.attempt_limit or 0, second.attempt_limit or 0)
    return _progress_rank(first, limit) > _progress_rank(second, limit)


async def _write_progress(user_id: int, payload: DailyProgressPayload, *, merge: bool, now: Optional[datetime] = None) -> DailyProgressPayload:
    now = now or datetime.now(timezone.utc)
    factory = get_session_factory()
    async with factory() as session:
        # Serialize read/merge/write, including the first insert. Lock is scoped
        # to the transaction and never depends on the process hosting a request.
        if session.bind.dialect.name == "postgresql":
            await session.execute(text("SELECT pg_advisory_xact_lock(:owner)"), {"owner": user_id})
        previous = await repo_get_daily_progress(session, user_id, payload.date)
        raw = dict(previous.progress) if previous and isinstance(previous.progress, dict) else {}
        identity = {"puzzle_id": payload.puzzle_id, "rules_version": payload.rules_version}
        incoming = {key: value.model_dump(mode="json", by_alias=True, exclude_none=True)
                    for key, value in payload.progress.items()}
        if not payload.puzzle_id and raw.get("_identity"):
            # Older clients may keep legacy history, but cannot replace shared play.
            legacy = raw.get("_legacy_history", {})
            raw["_legacy_history"] = {**(legacy if isinstance(legacy, dict) else {}), **incoming}
            serializable = raw
            result = payload
        else:
            same_identity = raw.get("_identity") == identity if payload.puzzle_id else True
            existing = _deserialize_progress(raw) if same_identity and merge else {}
            merged = {**existing}
            for key, value in payload.progress.items():
                current = merged.get(key)
                if payload.puzzle_id and current and _is_further(current, value):
                    continue
                merged[key] = value
            serializable = {key: value.model_dump(mode="json", by_alias=True, exclude_none=True)
                            for key, value in merged.items()}
            if payload.puzzle_id:
                serializable["_identity"] = identity
                if raw and not same_identity:
                    serializable["_legacy_history"] = raw
                elif "_legacy_history" in raw:
                    serializable["_legacy_history"] = raw["_legacy_history"]
            result = payload.model_copy(update={"progress": merged})
        await repo_upsert_daily_progress(session, user_id, payload.date, serializable)
        # Without a puzzle id this is legacy history, which never counts.
        if payload.puzzle_id and any(value.is_finished for value in result.progress.values()):
            await record_completion(session, user_id, payload.date, now)
        await session.commit()
        return result


async def store_daily_progress(user_id: int, payload: DailyProgressPayload) -> DailyProgressPayload:
    return await _write_progress(user_id, payload, merge=False)


async def merge_daily_progress(
    user_id: int, payload: DailyProgressPayload, *, now: Optional[datetime] = None
) -> DailyProgressPayload:
    return await _write_progress(user_id, payload, merge=True, now=now)


async def credit_finished_days() -> int:
    """Record completions for games a release without them has stored.

    Runs at every production start, because a rollback stores more of them.
    `updated_at` is the last save, so a day counts only when all of it was
    received in time.
    """
    credited = 0
    async with get_session_factory()() as session:
        rows = (await session.execute(
            select(DailyProgress.user_id, DailyProgress.puzzle_date, DailyProgress.progress, DailyProgress.updated_at)
            .join(DailyPuzzleSet, DailyPuzzleSet.puzzle_date == DailyProgress.puzzle_date)
            .outerjoin(
                DailyCompletion,
                and_(DailyCompletion.user_id == DailyProgress.user_id,
                     DailyCompletion.puzzle_date == DailyProgress.puzzle_date),
            )
            .where(DailyCompletion.user_id.is_(None))
        )).all()
        for user_id, day, raw, updated_at in rows:
            if not isinstance(raw, dict) or not raw.get("_identity"):
                continue
            if any(value.is_finished for value in _deserialize_progress(raw).values()):
                credited += await record_completion(session, user_id, day, ensure_utc(updated_at))
        await session.commit()
    return credited


async def load_progress_history(user_id: int) -> List[ProgressHistoryEntry]:
    window = max(settings.puzzle_history_days, 0)
    limit = window if window > 0 else None
    session_factory = get_session_factory()
    async with session_factory() as session:
        try:
            records = await repo_list_daily_progress(
                session, user_id, until=datetime.now(timezone.utc).date(), limit=limit, descending=True
            )
            await session.commit()
        except Exception:
            await session.rollback()
            raise
    entries: List[ProgressHistoryEntry] = []
    for record in records:
        payload = DailyProgressPayload(
            date=record.puzzle_date,
            progress=_deserialize_progress(record.progress),
        )
        entries.append(_summarize_payload(payload))
    entries.sort(key=lambda item: item.date, reverse=True)
    return entries


async def load_progress_aggregate(user_id: int) -> ProgressAggregate:
    history = await load_progress_history(user_id)
    total_games = sum(max(entry.total, 0) for entry in history)
    completed_games = sum(max(min(entry.completed, entry.total), 0) for entry in history)
    active_days = sum(1 for entry in history if entry.total > 0)
    return ProgressAggregate(
        total_games=total_games,
        completed_games=completed_games,
        active_days=active_days,
    )
