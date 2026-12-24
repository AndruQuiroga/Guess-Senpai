from __future__ import annotations

import logging
import re
import unicodedata
from dataclasses import dataclass
from typing import Sequence

from sqlalchemy import and_, case, func, insert, literal, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import MediaTitle, MediaTitleAlias
from .anilist import Media, MediaTitlePair, Title

logger = logging.getLogger(__name__)


SOURCE_PRIORITY = {
    "user_preferred": 0,
    "english": 1,
    "romaji": 2,
    "native": 3,
    "synonym": 4,
    "variant": 5,
    "canonical": 10,
}


@dataclass(frozen=True)
class TitleMatch:
    media_id: int
    title: str
    normalized: str
    source: str
    priority: int
    is_exact: bool


def normalize_title(value: str | None) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKD", value)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[^0-9A-Za-z]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.casefold()


def title_key(value: str | None) -> str:
    """Spelling-insensitive key for deciding whether two titles are the same.

    Ignores case, accents, punctuation and spacing ("Steins;Gate" is
    "steinsgate") but, unlike `normalize_title`, keeps every script.
    """
    text = unicodedata.normalize("NFKD", value or "").casefold()
    return "".join(ch for ch in text if ch.isalnum()) or " ".join(text.split())


def display_title(title: Title) -> str | None:
    """The one title an anime is listed under: English first, like the answers."""
    return title.english or title.userPreferred or title.romaji or title.native


def _determine_source(value: str, media: Media) -> str:
    title = media.title
    if value == (title.userPreferred or ""):
        return "user_preferred"
    if value == (title.english or ""):
        return "english"
    if value == (title.romaji or ""):
        return "romaji"
    if value == (title.native or ""):
        return "native"
    if value in (media.synonyms or []):
        return "synonym"
    return "variant"


def _dialect_name(session: AsyncSession) -> str:
    bind = session.sync_session.bind
    if bind is None:
        return ""
    return bind.dialect.name


def _create_insert(session: AsyncSession, model, values):
    dialect = _dialect_name(session)
    if dialect == "postgresql":
        stmt = pg_insert(model)
    elif dialect == "sqlite":
        stmt = sqlite_insert(model)
    else:
        stmt = insert(model)
    return stmt.values(values)


async def upsert_canonical(session: AsyncSession, media: Media) -> None:
    canonical_title = (
        media.title.userPreferred
        or media.title.english
        or media.title.romaji
        or media.title.native
        or str(media.id)
    )
    normalized = normalize_title(canonical_title)
    cover_image = None
    if media.coverImage:
        cover_image = (
            media.coverImage.extraLarge
            or media.coverImage.large
            or media.coverImage.medium
        )
    stmt = _create_insert(
        session,
        MediaTitle,
        {
            "id": media.id,
            "canonical_title": canonical_title,
            "normalized_title": normalized,
            "romaji_title": media.title.romaji,
            "english_title": media.title.english,
            "native_title": media.title.native,
            "user_preferred_title": media.title.userPreferred,
            "cover_image": cover_image,
            "format": media.format,
        },
    )
    update_values = {
        "canonical_title": canonical_title,
        "normalized_title": normalized,
        "romaji_title": media.title.romaji,
        "english_title": media.title.english,
        "native_title": media.title.native,
        "user_preferred_title": media.title.userPreferred,
        "cover_image": cover_image,
        "format": media.format,
        "updated_at": func.now(),
    }

    if hasattr(stmt, "on_conflict_do_update"):
        stmt = stmt.on_conflict_do_update(
            index_elements=[MediaTitle.id],
            set_=update_values,
        )
        await session.execute(stmt)
    else:  # pragma: no cover - fallback for unsupported dialects
        existing = await session.get(MediaTitle, media.id)
        if existing is None:
            session.add(
                MediaTitle(
                    id=media.id,
                    canonical_title=canonical_title,
                    normalized_title=normalized,
                    romaji_title=media.title.romaji,
                    english_title=media.title.english,
                    native_title=media.title.native,
                    user_preferred_title=media.title.userPreferred,
                    cover_image=cover_image,
                    format=media.format,
                )
            )
        else:
            existing.canonical_title = canonical_title
            existing.normalized_title = normalized
            existing.romaji_title = media.title.romaji
            existing.english_title = media.title.english
            existing.native_title = media.title.native
            existing.user_preferred_title = media.title.userPreferred
            existing.cover_image = cover_image
            existing.format = media.format


async def upsert_aliases(
    session: AsyncSession,
    media: Media,
    aliases: Sequence[str],
) -> None:
    payload: dict[str, dict[str, str | int]] = {}
    for value in aliases:
        if not value:
            continue
        normalized = normalize_title(value)
        if not normalized:
            continue
        source = _determine_source(value, media)
        priority = SOURCE_PRIORITY.get(source, SOURCE_PRIORITY["variant"])
        existing = payload.get(normalized)
        if existing is None or priority < int(existing["priority"]) or (
            priority == int(existing["priority"]) and len(value) < len(str(existing["alias"]))
        ):
            payload[normalized] = {
                "alias": value,
                "normalized_alias": normalized,
                "source": source,
                "priority": priority,
            }

    if not payload:
        return

    records = [
        {
            "media_id": media.id,
            "alias": record["alias"],
            "normalized_alias": key,
            "source": record["source"],
            "priority": record["priority"],
        }
        for key, record in payload.items()
    ]

    stmt = _create_insert(session, MediaTitleAlias, records)
    if hasattr(stmt, "on_conflict_do_update"):
        dialect = _dialect_name(session)
        conflict_kwargs = (
            {"constraint": "uq_media_title_alias_media"}
            if dialect == "postgresql"
            else {"index_elements": [MediaTitleAlias.media_id, MediaTitleAlias.normalized_alias]}
        )
        stmt = stmt.on_conflict_do_update(
            **conflict_kwargs,
            set_={
                "alias": stmt.excluded.alias,
                "source": stmt.excluded.source,
                "priority": stmt.excluded.priority,
                "updated_at": func.now(),
            },
        )
        await session.execute(stmt)
    else:  # pragma: no cover - fallback for unsupported dialects
        for record in records:
            existing = await session.execute(
                select(MediaTitleAlias).where(
                    MediaTitleAlias.media_id == record["media_id"],
                    MediaTitleAlias.normalized_alias == record["normalized_alias"],
                )
            )
            alias_obj = existing.scalar_one_or_none()
            if alias_obj is None:
                session.add(MediaTitleAlias(**record))
            else:
                alias_obj.alias = record["alias"]
                alias_obj.source = record["source"]
                alias_obj.priority = record["priority"]


async def ingest_media(
    session: AsyncSession,
    media: Media,
    alias_values: Sequence[str] | None = None,
) -> None:
    await upsert_canonical(session, media)
    aliases = list(alias_values) if alias_values is not None else []
    if not aliases:
        titles = [
            media.title.userPreferred,
            media.title.english,
            media.title.romaji,
            media.title.native,
        ]
        titles.extend(media.synonyms or [])
        aliases = [value for value in titles if value]
    await upsert_aliases(session, media, aliases)


async def ingest_missing(session: AsyncSession, items: Sequence[Media | MediaTitlePair]) -> None:
    """Index the titles of anime the index does not know yet; known rows stay as they are."""
    if not items:
        return
    ids = [item.id for item in items]
    known = set((await session.scalars(select(MediaTitle.id).where(MediaTitle.id.in_(ids)))).all())
    for item in items:
        if item.id in known:
            continue
        known.add(item.id)
        await ingest_media(session, item if isinstance(item, Media) else Media(id=item.id, title=item.title))


# A popular anime has a dozen or more matching aliases, so read well past the
# number of rows wanted before keeping one per anime.
_ROWS_PER_RESULT = 25


def _like(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _is_lossy(query: str) -> bool:
    """Whether `normalize_title` would drop letters, e.g. Japanese ones."""
    return any(ch.isalnum() and not normalize_title(ch) for ch in query)


async def _search_other_script(
    session: AsyncSession, query: str, limit: int
) -> list[tuple[MediaTitle, str, int, bool]]:
    """Matches for a query in another script: exact titles first, then short ones.

    A title in one script only ("進撃の巨人") has no alias of its own, while one
    with Latin letters in it does, so both tables are read before choosing.
    """
    pattern = _like(query)
    found: list[tuple[MediaTitle, str, str, int]] = []
    aliases = await session.execute(
        select(MediaTitle, MediaTitleAlias.alias, MediaTitleAlias.source, MediaTitleAlias.priority)
        .join(MediaTitleAlias, MediaTitleAlias.media_id == MediaTitle.id)
        .where(MediaTitleAlias.alias.ilike(pattern, escape="\\"))
        .order_by(func.length(MediaTitleAlias.alias), MediaTitle.id)
        .limit(limit * _ROWS_PER_RESULT)
    )
    found.extend((canonical, alias, source, priority) for canonical, alias, source, priority in aliases.all())
    for column in (MediaTitle.native_title, MediaTitle.canonical_title):
        titles = await session.scalars(
            select(MediaTitle)
            .where(column.ilike(pattern, escape="\\"))
            .order_by(func.length(column), MediaTitle.id)
            .limit(limit * 2)
        )
        found.extend(
            (canonical, getattr(canonical, column.key), "canonical", SOURCE_PRIORITY["canonical"])
            for canonical in titles
        )
    wanted = query.casefold()
    found.sort(key=lambda item: (item[1].casefold() != wanted, len(item[1]), item[0].id))
    return [(canonical, source, priority, text.casefold() == wanted) for canonical, text, source, priority in found]


async def search_titles(
    session: AsyncSession,
    query: str,
    limit: int = 8,
) -> list[TitleMatch]:
    """Anime with a title or alias matching `query`, one row each, best first.

    Order: exact, starts with the query (whole words first), contains it at a
    word start, contains every word in any order, contains it anywhere. Within
    a group, real titles come before synonyms and short titles (usually the
    first season) before long ones.
    """
    query = " ".join(query.split())
    if not query:
        return []
    results: dict[int, TitleMatch] = {}

    def add(canonical: MediaTitle, source: str, priority: int, is_exact: bool) -> None:
        if canonical.id in results:
            return
        title = (
            canonical.english_title
            or canonical.user_preferred_title
            or canonical.romaji_title
            or canonical.canonical_title
        )
        results[canonical.id] = TitleMatch(
            media_id=canonical.id,
            title=title,
            normalized=normalize_title(title),
            source=source,
            priority=priority,
            is_exact=is_exact,
        )

    async def add_aliases(condition, rank) -> None:
        rows = await session.execute(
            select(MediaTitle, MediaTitleAlias.source, MediaTitleAlias.priority, rank.label("rank"))
            .join(MediaTitleAlias, MediaTitleAlias.media_id == MediaTitle.id)
            .where(condition)
            .order_by(
                rank,
                case((MediaTitleAlias.priority < SOURCE_PRIORITY["synonym"], 0), else_=1),
                func.length(MediaTitleAlias.alias),
                MediaTitle.id,
            )
            .limit(limit * _ROWS_PER_RESULT)
        )
        for canonical, source, priority, value in rows.all():
            add(canonical, source, priority, value == 0)

    normalized = normalize_title(query)
    lossy = _is_lossy(query)
    if normalized and not lossy:
        words = normalized.split()
        # The same title spaced or punctuated differently: "kon" is "K-ON!".
        spaceless = normalized.replace(" ", "")
        await add_aliases(
            func.replace(MediaTitleAlias.normalized_alias, " ", "") == spaceless,
            literal(0),
        )
        same_title = dict(results)
        column = MediaTitleAlias.normalized_alias
        padded = literal(" ") + column
        every_word = and_(*(padded.like(f"% {word}%") for word in words))
        rank = case(
            (column == normalized, 0),
            (column.like(f"{normalized} %"), 1),
            (column.like(f"{normalized}%"), 2),
            (column.like(f"% {normalized}%"), 3),
            (every_word, 4),
            else_=5,
        )
        matches = or_(column.like(f"%{normalized}%"), every_word)
        # ILIKE on the raw alias uses the trigram index on PostgreSQL. SQLite
        # has none and scans, which its small databases can afford.
        await add_aliases(
            and_(*(MediaTitleAlias.alias.ilike(_like(word), escape="\\") for word in words), matches), rank
        )
        if len(results) < limit:
            # Accented aliases ("Pokémon") only match in their normalized form.
            # Runs separately: joining the two with OR would skip the index.
            results.clear()  # everything found above is found again, in order
            results.update(same_title)
            await add_aliases(matches, rank)
    elif lossy:
        for match in await _search_other_script(session, query, limit):
            add(*match)

    if not lossy and len(results) < limit:
        pattern = _like(query)
        rows = await session.scalars(
            select(MediaTitle)
            .where(
                or_(
                    MediaTitle.canonical_title.ilike(pattern, escape="\\"),
                    MediaTitle.native_title.ilike(pattern, escape="\\"),
                )
            )
            .order_by(func.length(MediaTitle.canonical_title), MediaTitle.id)
            .limit(limit * 2)
        )
        for canonical in rows:
            exact = query.casefold() in {
                (canonical.canonical_title or "").casefold(), (canonical.native_title or "").casefold()
            }
            add(canonical, "canonical", SOURCE_PRIORITY["canonical"], exact)

    return list(results.values())[:limit]
