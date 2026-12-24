"""Conservative numbered-season metadata using already-fetched AniList data."""

from __future__ import annotations

import re
from typing import Any, Iterable, Sequence

from .anilist import Media

_SEASON = re.compile(
    r"\b(?:season\s+(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)\s+season)\b", re.I
)
_ROMAN = re.compile(r"\s+(II|III|IV|V|VI|VII|VIII|IX|X)\s*$")
_ROMAN_NUMBERS = {
    "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6,
    "VII": 7, "VIII": 8, "IX": 9, "X": 10,
}
_PART = re.compile(r"\b(?:part|cour)\s*\d|\bfinal\s+season\b", re.I)


def media_titles(media: Media) -> list[str]:
    values = (
        media.title.english, media.title.romaji,
        media.title.userPreferred, media.title.native,
    )
    return list(dict.fromkeys(value for value in values if value))


def season_number(media: Media) -> int | None:
    """Never mistake an OP number, release year or split cour for a season.

    Explicit season labels take precedence. Unnumbered sequels and ambiguous
    parts stay unknown; short TV series without a prequel start at season one.
    No extra AniList lookups or guessed counts of prequel entries are needed.
    """
    if media.format not in {"TV", "TV_SHORT", "ONA"}:
        return None
    titles = media_titles(media)
    numbers = set()
    for title in titles:
        match = _SEASON.search(title)
        if match:
            numbers.add(int(match.group(1) or match.group(2)))
        elif (match := _ROMAN.search(title)) is not None:
            numbers.add(_ROMAN_NUMBERS[match.group(1)])
    if numbers:
        return next(iter(numbers)) if len(numbers) == 1 and min(numbers) > 0 else None
    if any(_PART.search(title) for title in titles):
        return None
    if media.relations is None:
        return None
    edges = (media.relations or {}).get("edges") or []
    if any(edge.get("relationType") in {"PREQUEL", "PARENT"} for edge in edges):
        return None
    return 1 if media.episodes is not None and 0 < media.episodes <= 52 else None


def series_groups(pool: Sequence[Media]) -> dict[int, set[int]]:
    """Connected prequel/sequel anime share an exclusion group, without I/O."""
    parents: dict[int, int] = {}

    def root(value: int) -> int:
        parents.setdefault(value, value)
        while parents[value] != value:
            parents[value] = parents[parents[value]]
            value = parents[value]
        return value

    for media in pool:
        root(media.id)
        for edge in (media.relations or {}).get("edges") or []:
            node = edge.get("node") or {}
            if (
                edge.get("relationType") in {"PREQUEL", "SEQUEL"}
                and node.get("type") == "ANIME"
                and node.get("id")
            ):
                parents[root(int(node["id"]))] = root(media.id)
    groups: dict[int, set[int]] = {}
    for media_id in parents:
        groups.setdefault(root(media_id), set()).add(media_id)
    return {media_id: groups[root(media_id)] for media_id in parents}


def season_options(
    media: Media, pool: Sequence[Media], groups: dict[int, set[int]]
) -> list[int]:
    """Offer a numbered-season question only for a known multi-season series.

    A numbered second/third season establishes the lower season numbers.
    Movies/specials, a sole season one, and ambiguous unnumbered follow-ups
    never manufacture a bonus question. Already-fetched entries suffice.
    """
    target = season_number(media)
    if target is None:
        return []
    family = groups.get(media.id, {media.id})
    known = [
        season_number(item) or 0 for item in pool
        if item.id in family and item.status not in {"NOT_YET_RELEASED", "CANCELLED"}
    ]
    latest = max(known, default=0)
    return list(range(1, latest + 1)) if latest > 1 and target <= latest else []


def series_titles(
    media: Media, pool: Sequence[Media], groups: dict[int, set[int]]
) -> list[str]:
    """Accept the series name separately from its numbered-season bonus."""
    family = groups.get(media.id, {media.id})
    titles = [title for item in pool if item.id in family for title in media_titles(item)]
    titles.extend(media_titles(media))
    return _with_series_names(titles)


def without_season(title: str) -> str:
    """`title` without an explicit "Season 2" / "2nd Season" and what follows."""
    match = _SEASON.search(title)
    return title[:match.start()].strip(" :,-") if match else title


def _with_series_names(titles: Sequence[str]) -> list[str]:
    result = list(titles)
    # Explicit numbering may be present even when the prequel is outside the pool.
    for title in titles:
        match = _SEASON.search(title) or _ROMAN.search(title)
        if match:
            base = title[:match.start()].strip(" :,-")
            if base:
                result.append(base)
    return list(dict.fromkeys(result))


# How one anime relates to another within a franchise. CHARACTER and OTHER
# (cameos, crossover shorts) are left out: they join unrelated shows.
_LINKS = {
    "PREQUEL": ("series", "series"),
    "SEQUEL": ("series", "series"),
    "ALTERNATIVE": ("alternative", "alternative"),
    "PARENT": ("parent", "child"),
    "SIDE_STORY": ("child", "parent"),
    "SUMMARY": ("child", "parent"),
    "SPIN_OFF": ("child", "parent"),
}


class SeriesCatalog:
    """Titles and relations of many anime, for "is this the same show?" checks.

    Takes raw AniList records, so a large ranking needs no model validation.
    """

    def __init__(self, records: Iterable[dict[str, Any]] = ()) -> None:
        self._titles: dict[int, list[str]] = {}
        self._synonyms: dict[int, list[str]] = {}
        self._links: dict[int, set[tuple[str, int]]] = {}
        for record in records:
            self._add(record)

    def _add(self, record: dict[str, Any]) -> None:
        media_id = int(record["id"])
        self._titles.setdefault(media_id, []).extend(
            value for value in (record.get("title") or {}).values() if value
        )
        self._synonyms[media_id] = [value for value in record.get("synonyms") or [] if value]
        for edge in (record.get("relations") or {}).get("edges") or []:
            node = edge.get("node") or {}
            kinds = _LINKS.get(edge.get("relationType") or "")
            if kinds is None or node.get("type") != "ANIME" or not node.get("id"):
                continue
            other = int(node["id"])
            self._links.setdefault(media_id, set()).add((kinds[0], other))
            self._links.setdefault(other, set()).add((kinds[1], media_id))
            romaji = (node.get("title") or {}).get("romaji")
            if romaji:
                self._titles.setdefault(other, []).append(romaji)

    def franchise(self, media: Media, *related: Media) -> tuple[set[int], list[str]]:
        """Ids and accepted titles of every known entry of `media`'s franchise.

        `related` adds what is known about anime outside the catalog. The walk
        goes up to the main series and then down to its side entries, never up
        again, so a crossover film does not merge the two shows it joins.
        """
        extra = SeriesCatalog(
            item.model_dump(include={"id", "title", "synonyms", "relations"}) for item in (media, *related)
        )
        sources = (self, extra)

        def linked(ids: set[int], *kinds: str) -> set[int]:
            return {
                other
                for source in sources
                for media_id in ids
                for kind, other in source._links.get(media_id, ())
                if kind in kinds
            }

        def seasons(ids: set[int]) -> set[int]:
            found, fresh = set(ids), set(ids)
            while fresh:
                fresh = linked(fresh, "series") - found
                found |= fresh
            return found

        main = seasons({media.id})
        main = seasons(main | linked(main, "parent", "alternative"))
        family = seasons(main | linked(main, "child", "alternative"))
        titles = [
            title for source in sources for media_id in family for title in source._titles.get(media_id, ())
        ]
        synonyms = [
            title for source in sources for media_id in family for title in source._synonyms.get(media_id, ())
        ]
        return family, list(dict.fromkeys(_with_series_names(titles) + synonyms))
