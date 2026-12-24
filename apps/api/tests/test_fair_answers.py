"""Search, title and character matching that accept what a player reasonably means."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from sqlalchemy.dialects import postgresql
from starlette.requests import Request

from app.core.config import settings
from app.core.database import get_session_factory
from app.puzzles import engine
from app.routers import puzzles as puzzles_router
from app.routers.puzzles import GuessVerificationPayload
from app.services import anidle_evaluator, title_index
from app.services.anidle_evaluator import AnidleEvaluationService, AnidleGuessEvaluationPayload
from app.services.anilist import (
    AniListRateLimited,
    Character,
    CharacterName,
    Media,
    MediaCharacterEdge,
    MediaCharacters,
    MediaTitlePair,
    Title,
)
from app.services.anime_seasons import SeriesCatalog
from app.services.cache import InMemoryCache
from app.services.character_index import ingest_character, name_matches, search_characters

REQUEST = Request(scope={"type": "http", "headers": [], "app": None})


def anime(media_id: int, english: str | None, romaji: str | None = None, *, relations=(), **fields) -> Media:
    edges = [
        {"relationType": kind, "node": {"id": other, "type": "ANIME", "title": {"romaji": f"Romaji {other}"}}}
        for kind, other in relations
    ]
    title = Title(english=english, romaji=romaji, userPreferred=romaji or english, native=fields.pop("native", None))
    return Media(id=media_id, title=title, relations={"edges": edges}, format="TV", **fields)


MOB = [
    anime(1, "Mob Psycho 100", synonyms=["Моб Психо 100", "Mob Psycho One Hundred"], relations=[("SEQUEL", 2)]),
    anime(2, "Mob Psycho 100 II", relations=[("PREQUEL", 1), ("SEQUEL", 3)]),
    anime(3, "Mob Psycho 100 III", relations=[("PREQUEL", 2)]),
]


async def index(*items) -> None:
    async with get_session_factory()() as session:
        for item in items:
            await title_index.ingest_media(session, item, engine._title_variants(item))
        await session.commit()


async def search(query: str, limit: int = 8) -> list[tuple[int, str]]:
    async with get_session_factory()() as session:
        return [(m.media_id, m.title) for m in await title_index.search_titles(session, query, limit=limit)]


# --- title search ----------------------------------------------------------------


@pytest.mark.asyncio
async def test_each_season_is_one_row_under_its_english_title():
    await index(*MOB, anime(4, "Attack on Titan", "Shingeki no Kyojin", native="進撃の巨人"))
    assert await search("mob psycho") == [(1, "Mob Psycho 100"), (2, "Mob Psycho 100 II"), (3, "Mob Psycho 100 III")]
    for query in ("shingeki", "進撃の巨人", "titan attack"):
        assert await search(query) == [(4, "Attack on Titan")]
    assert await search("100%") != [] and await search("_") == []


@pytest.mark.asyncio
async def test_better_matches_come_first():
    await index(
        anime(1, "Phone Tales"),
        anime(2, "The One Show"),
        anime(3, "Onegai Teacher"),
        anime(4, "One Piece"),
        anime(5, "One"),
        anime(6, "Pokémon"),
        anime(7, "Some Show", synonyms=["One Shot"]),
    )
    assert [media_id for media_id, _ in await search("one")] == [5, 4, 7, 3, 2, 1]
    assert [media_id for media_id, _ in await search("one", limit=2)] == [5, 4]
    assert await search("pokemon") == [(6, "Pokémon")]


@pytest.mark.asyncio
async def test_postgres_still_filters_on_the_indexed_column():
    statements = []

    class Session:
        async def execute(self, statement):
            statements.append(str(statement.compile(dialect=postgresql.dialect())))

            class Rows:
                @staticmethod
                def all():
                    return []

            return Rows()

        async def scalars(self, _statement):
            return []

    await title_index.search_titles(Session(), "mob psycho")
    # A cheap look for the same title spaced differently, the indexed search, the fallback.
    same_title, indexed, fallback = statements
    assert "replace(" in same_title and "ILIKE" not in same_title
    assert indexed.count("media_title_aliases.alias ILIKE") == 2
    assert "ILIKE" not in fallback


@pytest.fixture
def remote(monkeypatch):
    """AniList's title search, plus the cache; counts the requests made."""
    cache, calls = InMemoryCache(), []

    async def get_cache(_url=None):
        return cache

    async def search_media(query, *, limit=10, token=None):
        calls.append(query)
        return [MediaTitlePair(id=media.id, title=media.title) for media in MOB]

    monkeypatch.setattr(puzzles_router, "get_cache", get_cache)
    monkeypatch.setattr(puzzles_router, "search_media", search_media)
    puzzles_router._top_ups.clear()
    yield calls
    puzzles_router._top_ups.clear()


@pytest.mark.asyncio
async def test_a_short_list_is_completed_once_from_anilist(remote):
    await index(MOB[0])
    for _ in range(3):
        response = await puzzles_router.search_titles(REQUEST, q="mob psycho", limit=8)
        assert [row.id for row in response.results] == [1, 2, 3]
    assert remote == ["mob psycho"]
    # The seasons are indexed now, and what AniList knew about the first is kept.
    assert [media_id for media_id, _ in await search("psycho")] == [1, 2, 3]
    assert await search("one hundred") == [(1, "Mob Psycho 100")]


@pytest.mark.asyncio
async def test_completing_lists_is_rationed(remote):
    await index(MOB[0])
    await puzzles_router.search_titles(REQUEST, q="mo", limit=8)
    assert remote == []
    for length in range(3, 15):
        response = await puzzles_router.search_titles(REQUEST, q="mob psycho 100"[:length], limit=8)
        assert response.results[0].id == 1
    for spaces in range(1, 12):
        await puzzles_router.search_titles(REQUEST, q="mob" + " " * spaces + "psycho 1", limit=8)
    assert len(remote) <= puzzles_router._TOP_UPS_PER_MINUTE
    assert len(set(remote)) == len(remote)


@pytest.mark.asyncio
async def test_a_busy_anilist_leaves_the_indexed_titles(remote, monkeypatch):
    await index(MOB[0])

    async def busy(*args, **kwargs):
        raise AniListRateLimited(30)

    monkeypatch.setattr(puzzles_router, "search_media", busy)
    response = await puzzles_router.search_titles(REQUEST, q="mob", limit=8)
    assert [row.title for row in response.results] == ["Mob Psycho 100"]


# --- same show ---------------------------------------------------------------------


def catalog(*items: Media) -> SeriesCatalog:
    return SeriesCatalog(item.model_dump(mode="json") for item in items)


def test_franchise_covers_seasons_films_and_remakes_but_not_neighbours():
    conan = anime(10, "Case Closed", relations=[("SIDE_STORY", 12), ("CHARACTER", 14)])
    lupin = anime(11, "Lupin the 3rd", relations=[("SEQUEL", 13), ("SIDE_STORY", 12)])
    crossover = anime(12, "Lupin vs Conan", relations=[("PARENT", 10), ("PARENT", 11)])
    known = catalog(*MOB, conan, lupin, crossover)
    assert known.franchise(MOB[2])[0] == {1, 2, 3}
    assert known.franchise(conan)[0] == {10, 12}
    assert known.franchise(lupin)[0] == {11, 12, 13}
    assert known.franchise(crossover)[0] == {10, 11, 12, 13}

    # Two films of one series, and a remake.
    series = anime(20, "Series", relations=[("SIDE_STORY", 21), ("SIDE_STORY", 22), ("ALTERNATIVE", 23)])
    film = anime(21, "Film", relations=[("PARENT", 20)])
    assert catalog(series).franchise(film)[0] == {20, 21, 22, 23}
    # Without the ranking, the two anime at hand are still compared.
    assert SeriesCatalog().franchise(MOB[1], MOB[0])[0] == {1, 2, 3}


@pytest.fixture
def verify(monkeypatch):
    pool = [
        *MOB,
        anime(4, "Mob Rules"),
        anime(5, "Love Live! School Idol Project"),
        anime(6, "Love Live! Sunshine!!"),
    ]
    pool[2].characters = MediaCharacters(
        edges=[MediaCharacterEdge(node=Character(id=70, name=CharacterName(full="Shigeo Kageyama", native="影山茂夫")))]
    )
    by_id = {media.id: media for media in pool}
    cache = InMemoryCache()

    async def get_cache(_url=None):
        await cache.set(
            engine._popular_cache_key(datetime.now(timezone.utc).date()),
            [media.model_dump(mode="json") for media in pool],
        )
        return cache

    async def details(media_id, *_args):
        return by_id[media_id]

    async def no_upstream(*_args, **_kwargs):
        raise AssertionError("Verifying must not ask AniList for the franchise")

    monkeypatch.setattr(puzzles_router, "get_cache", get_cache)
    monkeypatch.setattr(engine, "_load_media_details", details)
    monkeypatch.setattr(engine.anilist, "gql_request", no_upstream)

    async def run(media_id: int, guess: str, **fields):
        return await puzzles_router.verify_guess(GuessVerificationPayload(media_id=media_id, guess=guess, **fields))

    return run


@pytest.mark.asyncio
async def test_any_season_of_the_show_is_right(verify):
    assert (await verify(3, "whatever", guess_media_id=1)).anime_match
    for guess in ("Mob Psycho 100", "mob psycho 100 ii", "MOB-PSYCHO 100: Season 2", "Mob Psycho One Hundred"):
        assert (await verify(3, guess)).anime_match, guess
    for guess, guess_id in (("Mob Rules", 4), ("Mob", None), ("Mob Psycho", None), ("season 2", None)):
        assert not (await verify(3, guess, guess_media_id=guess_id)).anime_match, guess
    assert not (await verify(5, "Love Live! Sunshine!!", guess_media_id=6)).anime_match


@pytest.mark.asyncio
async def test_the_ranking_is_read_from_the_cache_once(verify, monkeypatch):
    built = []
    real = engine.anime_seasons.SeriesCatalog

    class Counting(real):
        def __init__(self, records=()):
            records = list(records)
            built.append(len(records))
            super().__init__(records)

    monkeypatch.setattr(engine.anime_seasons, "SeriesCatalog", Counting)
    for _ in range(3):
        await verify(3, "Mob Psycho 100")
    assert built.count(6) == 1


# --- characters --------------------------------------------------------------------


@pytest.mark.parametrize(
    "guess, name, expected",
    [
        ("Edward Elric", "Edward Elric", True),
        ("elric EDWARD", "Edward Elric", True),
        ("Elric", "Edward Elric", True),
        ("edward-san", "Edward Elric", True),
        ("Luffy", "Monkey D. Luffy", True),
        ("sato", "Kazuma Satō", True),
        ("Kenichi", "Ken'ichi Shirahama", True),
        ("cc", "C.C.", True),
        ("L", "L", True),
        ("影山茂夫", "影山茂夫", True),
        ("D", "Monkey D. Luffy", False),
        ("san", "Nobita San", False),
        ("Dr.", "Dr. Stone", False),
        ("of the", "Knight of the Moon", False),
        ("Edward Mustang", "Edward Elric", False),
        ("Edwar", "Edward Elric", False),
        ("Alphonse Elric", "Edward Elric", False),
        ("!!", "Edward Elric", False),
    ],
)
def test_character_names(guess, name, expected):
    assert name_matches(guess, [name, None]) is expected


@pytest.mark.asyncio
async def test_verify_accepts_one_name_of_the_character(verify):
    for guess, expected in (("kageyama", True), ("Shigeo", True), ("Reigen", False), ("...", False)):
        response = await verify(3, "", character_guess=guess, target_character_id=70)
        assert response.character_match is expected, guess
    assert (await verify(3, "Mob Psycho 100", character_guess="Kageyama", target_character_id=70)).correct


# --- Anidle ------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_anidle_only_charges_for_an_anime_the_player_named(monkeypatch):
    remake = anime(8, "Hunter Show", synonyms=["HS"])
    original = anime(9, "Hunter Show")
    by_id = {media.id: media for media in [*MOB, remake, original]}
    await index(*by_id.values())

    async def details(media_id, *_args):
        return by_id[media_id]

    async def nothing(*_args, **_kwargs):
        return []

    monkeypatch.setattr(engine, "_load_media_details", details)
    monkeypatch.setattr(anidle_evaluator, "search_media", nothing)
    service = AnidleEvaluationService(cache=InMemoryCache(), session_factory=get_session_factory(), user=None)

    async def evaluate(target: int, guess: str, guess_id: int | None = None):
        return await service.evaluate_guess(
            AnidleGuessEvaluationPayload(puzzle_media_id=target, guess=guess, guess_media_id=guess_id)
        )

    partial = await evaluate(2, "mob psy")
    assert (partial.matched, partial.correct, partial.genres) == (False, False, [])
    # Anidle asks for the exact entry, so another season is a real, wrong guess.
    first = await evaluate(2, "mob-psycho 100")
    assert (first.matched, first.correct, first.title) == (True, False, "Mob Psycho 100")
    assert (await evaluate(2, "anything", 2)).correct
    # Two shows share this title: it counts for the one being looked for.
    assert (await evaluate(8, "Hunter Show")).correct
    assert (await evaluate(9, "Hunter Show")).correct
    assert (await evaluate(8, "hs")).correct


@pytest.mark.asyncio
async def test_the_pool_becomes_searchable_without_touching_known_titles(monkeypatch):
    await index(MOB[0])

    async def fetch(**_kwargs):
        return [Media(id=1, title=Title(english="Renamed")), *MOB[1:]]

    monkeypatch.setattr(engine.anilist, "fetch_popular_pool", fetch)
    await engine._load_popular_pool(datetime.now(timezone.utc).date(), InMemoryCache(), settings)
    assert [title for _, title in await search("mob psycho")] == [
        "Mob Psycho 100", "Mob Psycho 100 II", "Mob Psycho 100 III"
    ]


# --- found in review --------------------------------------------------------------


@pytest.mark.parametrize(
    "guess, name, expected",
    [
        ("L", "L Lawliet", True),
        ("Van", "Van Fanel", True),
        ("King", "King Bradley", True),
        ("Jinwoo", "Jin-Woo Sung", True),
        ("Sung Jinwoo", "Jin-Woo Sung", True),
        ("Jin-Woo", "Jin-Woo Sung", True),
        ("Gojo", "Satoru Gojou", True),
        ("Satoru Gojo", "Satoru Gojou", True),
        ("Yuji", "Yuuji Itadori", True),
        ("Shoto Todoroki", "Shouto Todoroki", True),
        ("D", "Monkey D. Luffy", False),
        ("san", "Kaonashi-san", False),
        ("Dr", "Dr. Kureha", False),
        ("S", "Satoru Gojou", False),
        ("Goku", "Satoru Gojou", False),
    ],
)
def test_names_as_players_write_them(guess, name, expected):
    assert name_matches(guess, [name]) is expected


@pytest.mark.asyncio
async def test_character_search_reads_long_vowels_either_way():
    async with get_session_factory()() as session:
        for character_id, name in ((1, "Yuuji Itadori"), (2, "Shouto Todoroki")):
            await ingest_character(
                session, Character(id=character_id, name=CharacterName(full=name, userPreferred=name))
            )
        await session.commit()
        for query, expected in (("yuji", 1), ("shoto todo", 2), ("Yuuji", 1)):
            assert [match.character_id for match in await search_characters(session, query)] == [expected]


@pytest.mark.asyncio
async def test_a_title_spaced_differently_is_still_that_title():
    await index(
        anime(1, "K-ON!"),
        *(anime(10 + i, f"Kon{word}") for i, word in enumerate("osuba ohana ana ichi ki ku ko ma mi mu".split())),
    )
    results = await search("kon")
    assert results[0] == (1, "K-ON!") and len(results) == 8


@pytest.mark.asyncio
async def test_an_exact_japanese_title_comes_first():
    seasons = ["Season 2", "Season 3", "The Final Season", "OAD", "Movie", "Part 2", "LOST GIRLS", "Chronicle", "X"]
    await index(
        *(anime(10 + i, f"Attack on Titan {s}", native=f"進撃の巨人 {s}") for i, s in enumerate(seasons)),
        anime(99, "Attack on Titan", "Shingeki no Kyojin", native="進撃の巨人"),
    )
    results = await search("進撃の巨人")
    assert results[0] == (99, "Attack on Titan") and len(results) == 8


def test_anidle_answers_are_not_spin_offs():
    pool = [anime(i, f"Show {i}", popularity=1000 - i) for i in range(10)]
    pool[0] = anime(0, "Show: The Film", popularity=1000, relations=[("PARENT", 1)])
    manga = anime(2, "Show 2", popularity=998)
    manga.relations = {"edges": [{"relationType": "PARENT", "node": {"type": "MANGA"}}]}
    pool[2] = manga
    ids = {media.id for media in engine._anidle_answer_pool(pool, pool)}
    assert 0 not in ids and {1, 2} <= ids
