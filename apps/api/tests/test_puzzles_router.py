from __future__ import annotations

from datetime import date

import pytest
from httpx import AsyncClient
from starlette.requests import Request

from app import main as app_main
from app.core.database import get_session_factory
from app.puzzles import engine as puzzle_engine
from app.puzzles.engine import _title_variants
from app.routers import puzzles as puzzles_router
from app.routers.puzzles import AnidleGuessEvaluationPayload, GuessVerificationPayload
from app.services import character_index, title_index
from app.services import anidle_evaluator
from app.services.anilist import (
    Character,
    CharacterImage,
    CharacterName,
    Media,
    MediaCharacterEdge,
    MediaTitlePair,
    Title,
)
from app.puzzles.models import DailyProgressPayload, GameProgressPayload


def make_media(media_id: int, title_text: str) -> Media:
    return Media(
        id=media_id,
        title=Title(
            userPreferred=title_text,
            english=title_text,
            romaji=title_text,
            native=title_text,
        ),
        synonyms=[title_text],
        format="TV",
    )


@pytest.mark.asyncio
async def test_search_titles_prefers_index(monkeypatch: pytest.MonkeyPatch) -> None:
    media = make_media(9001, "Indexed Story")
    session_factory = get_session_factory()

    async with session_factory() as session:
        await title_index.ingest_media(session, media, _title_variants(media))
        await session.commit()

    called_remote = False

    async def fake_search_media(*args, **kwargs):
        nonlocal called_remote
        called_remote = True
        return []

    monkeypatch.setattr(puzzles_router, "search_media", fake_search_media)

    request = Request(scope={"type": "http", "headers": [], "app": None})
    # A full list needs nothing from AniList (test_fair_answers covers short ones).
    response = await puzzles_router.search_titles(request, q="Indexed", limit=1)

    assert response.results
    assert response.results[0].id == media.id
    assert not called_remote


@pytest.mark.asyncio
async def test_search_titles_falls_back_to_remote(monkeypatch: pytest.MonkeyPatch) -> None:
    remote_media = make_media(7777, "Remote Story")

    call_count = {"value": 0}

    async def fake_search_titles(session, query, limit=8):  # type: ignore[override]
        call_count["value"] += 1
        if call_count["value"] == 1:
            return []
        return [
            title_index.TitleMatch(
                media_id=remote_media.id,
                title=remote_media.title.userPreferred or "Remote Story",
                normalized=title_index.normalize_title(remote_media.title.userPreferred),
                source="remote",
                priority=0,
                is_exact=True,
            )
        ]

    async def fake_search_media(query: str, limit: int = 8, token: str | None = None):
        return [MediaTitlePair(id=remote_media.id, title=remote_media.title)]

    async def fake_load_media_details(media_id: int, cache, settings):
        return remote_media

    monkeypatch.setattr(puzzles_router.title_index, "search_titles", fake_search_titles)
    monkeypatch.setattr(puzzles_router, "search_media", fake_search_media)
    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)

    request = Request(scope={"type": "http", "headers": [], "app": None})
    response = await puzzles_router.search_titles(request, q="Remote", limit=5)

    assert call_count["value"] == 2
    assert response.results
    assert response.results[0].id == remote_media.id


@pytest.mark.asyncio
async def test_evaluate_guess_falls_back_to_remote(monkeypatch: pytest.MonkeyPatch) -> None:
    target_media = make_media(100, "Target Show")
    guess_media = make_media(200, "Guess Show")
    media_by_id = {target_media.id: target_media, guess_media.id: guess_media}

    async def fake_load_media_details(media_id: int, _cache, _settings):
        return media_by_id[media_id]

    async def fake_search_titles(session, query, limit=5):  # type: ignore[override]
        return []

    search_called = False

    async def fake_search_media(query: str, limit: int = 5, token: str | None = None):
        nonlocal search_called
        search_called = True
        return [MediaTitlePair(id=guess_media.id, title=guess_media.title)]

    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)
    monkeypatch.setattr(puzzles_router.title_index, "search_titles", fake_search_titles)
    monkeypatch.setattr(anidle_evaluator, "search_media", fake_search_media)

    request = Request(scope={"type": "http", "headers": [], "app": None})
    payload = AnidleGuessEvaluationPayload(puzzle_media_id=target_media.id, guess="Guess Show")

    response = await puzzles_router.evaluate_anidle_guess(request, payload)

    assert search_called
    assert response.title == "Guess Show"
    assert response.correct is False


@pytest.mark.asyncio
async def test_get_progress_without_session_returns_empty_payload() -> None:
    request = Request(scope={"type": "http", "headers": []})

    response = await puzzles_router.get_progress(request, d="2024-01-02")

    assert response.date == date(2024, 1, 2)
    assert response.progress == {}


@pytest.mark.asyncio
async def test_put_progress_without_session_returns_request_payload(monkeypatch: pytest.MonkeyPatch) -> None:
    called = False

    async def fake_merge_daily_progress(user_id, payload):  # type: ignore[override]
        nonlocal called
        called = True
        return payload

    monkeypatch.setattr(puzzles_router, "merge_daily_progress", fake_merge_daily_progress)

    request = Request(scope={"type": "http", "headers": []})
    payload = DailyProgressPayload(
        date=date(2024, 1, 3),
        progress={
            "anidle": GameProgressPayload(completed=False, round=1, guesses=["Guess"]),
        },
    )

    response = await puzzles_router.put_progress(request, payload)

    assert response.date == payload.date
    assert response.progress == payload.progress
    assert called is False


@pytest.mark.asyncio
async def test_batch_evaluate_reuses_cached_media(monkeypatch: pytest.MonkeyPatch) -> None:
    target_media = make_media(300, "Target Show")
    guess_media = make_media(400, "Guess Show")
    media_by_id = {target_media.id: target_media, guess_media.id: guess_media}

    load_calls = {"count": 0}

    async def fake_load_media_details(media_id: int, _cache, _settings):
        load_calls["count"] += 1
        return media_by_id[media_id]

    async def fake_search_titles(session, query, limit=5):  # type: ignore[override]
        return []

    remote_calls = {"count": 0}

    async def fake_search_media(query: str, limit: int = 5, token: str | None = None):
        remote_calls["count"] += 1
        return [MediaTitlePair(id=guess_media.id, title=guess_media.title)]

    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)
    monkeypatch.setattr(anidle_evaluator.title_index, "search_titles", fake_search_titles)
    monkeypatch.setattr(anidle_evaluator, "search_media", fake_search_media)

    request = Request(scope={"type": "http", "headers": [], "app": None})
    payloads = [
        AnidleGuessEvaluationPayload(puzzle_media_id=target_media.id, guess="Guess Show"),
        AnidleGuessEvaluationPayload(puzzle_media_id=target_media.id, guess="Guess Show"),
    ]

    responses = await puzzles_router.evaluate_anidle_guess_batch(request, payloads)

    assert len(responses) == 2
    assert load_calls["count"] == 2
    assert remote_calls["count"] == 1


@pytest.mark.asyncio
async def test_verify_guess_requires_dual_match(monkeypatch: pytest.MonkeyPatch) -> None:
    target_media = make_media(222, "Legendary Show")
    target_character = MediaCharacterEdge(
        role="MAIN",
        node=Character(
            id=777,
            name=CharacterName(
                full="Protagonist",
                userPreferred="Protagonist",
                native=None,
            ),
            image=CharacterImage(large="https://cdn.example.com/protagonist.jpg"),
        ),
    )

    class DummyCache:
        async def remember(self, _key, _ttl, creator):  # type: ignore[override]
            return await creator()

    dummy_cache = DummyCache()

    async def fake_get_cache(_url):  # type: ignore[override]
        return dummy_cache

    media_by_id = {target_media.id: target_media}

    async def fake_load_media_details(media_id: int, _cache, _settings):
        return media_by_id[media_id]

    async def fake_load_aliases(_session, _character_id):  # type: ignore[override]
        return ["Protagonist"]

    monkeypatch.setattr(puzzles_router, "get_cache", fake_get_cache)
    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)
    monkeypatch.setattr(
        puzzle_engine,
        "_featured_character_edge",
        lambda _media, _excluded: target_character,
        raising=False,
    )
    monkeypatch.setattr(character_index, "load_character_aliases", fake_load_aliases)

    payload = GuessVerificationPayload(
        media_id=target_media.id,
        guess=target_media.title.english or "Legendary Show",
        character_guess="Incorrect",  # wrong character
    )

    response = await puzzles_router.verify_guess(payload)

    assert response.anime_match is True
    assert response.character_match is False
    assert response.correct is False

    success_payload = GuessVerificationPayload(
        media_id=target_media.id,
        guess=target_media.title.english or "Legendary Show",
        guess_character_id=target_character.node.id,
    )

    success = await puzzles_router.verify_guess(success_payload)

    assert success.correct is True
    assert success.character_match is True
    assert success.character == "Protagonist"


@pytest.mark.asyncio
async def test_verify_endpoint_reports_season_flags(monkeypatch: pytest.MonkeyPatch) -> None:
    target_media = make_media(333, "Seasoned Story")
    target_media.season = "SPRING"
    target_media.seasonYear = 2010

    class DummyCache:
        async def remember(self, key, ttl, creator):  # type: ignore[override]
            return await creator()

        async def set(self, key, value, ttl):  # type: ignore[override]
            return None

        async def get(self, key):  # type: ignore[override]
            return None

    dummy_cache = DummyCache()

    async def fake_get_cache(_url):  # type: ignore[override]
        return dummy_cache

    media_by_id = {target_media.id: target_media}

    async def fake_load_media_details(media_id: int, cache, settings):
        return media_by_id[media_id]

    monkeypatch.setattr(app_main, "register_database", lambda app: None)
    monkeypatch.setattr(puzzles_router, "get_cache", fake_get_cache)
    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)

    app = app_main.create_app()

    async with AsyncClient(app=app, base_url="http://testserver") as client:
        response_title = await client.post(
            "/puzzles/verify",
            json={
                "media_id": target_media.id,
                "guess": target_media.title.english,
            },
        )
        assert response_title.status_code == 200
        payload = response_title.json()
        assert payload["anime_match"] is True
        assert payload["season_match"] is None
        assert payload["season_year_match"] is None

        response_year_only = await client.post(
            "/puzzles/verify",
            json={
                "media_id": target_media.id,
                "guess": target_media.title.english,
                "season_year": target_media.seasonYear - 5,
            },
        )
        assert response_year_only.status_code == 200
        year_payload = response_year_only.json()
        assert year_payload["anime_match"] is True
        assert year_payload["season_match"] is None
        assert year_payload["season_year_match"] is False

        response_combined = await client.post(
            "/puzzles/verify",
            json={
                "media_id": target_media.id,
                "guess": target_media.title.english,
                "season": "spring",
                "season_year": target_media.seasonYear,
            },
        )
        assert response_combined.status_code == 200
        combined_payload = response_combined.json()
        assert combined_payload["anime_match"] is True
        assert combined_payload["season_match"] is True
        assert combined_payload["season_year_match"] is True


@pytest.mark.asyncio
async def test_search_titles_caches_remote_results(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services.cache import InMemoryCache

    remote_media = make_media(4242, "Attack on Titan")
    cache = InMemoryCache()
    remote_calls = {"value": 0}
    warmed: list[int] = []

    async def fake_get_cache(_url=None):
        return cache

    async def empty_index(session, query, limit=8):  # type: ignore[override]
        return []

    async def fake_search_media(query: str, limit: int = 8, token: str | None = None):
        remote_calls["value"] += 1
        return [MediaTitlePair(id=remote_media.id, title=remote_media.title)]

    async def fake_load_media_details(media_id: int, _cache, _settings):
        warmed.append(media_id)
        return remote_media

    monkeypatch.setattr(puzzles_router, "get_cache", fake_get_cache)
    monkeypatch.setattr(puzzles_router.title_index, "search_titles", empty_index)
    monkeypatch.setattr(puzzles_router, "search_media", fake_search_media)
    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)

    request = Request(scope={"type": "http", "headers": [], "app": None})
    first = await puzzles_router.search_titles(request, q="AoT", limit=5)
    second = await puzzles_router.search_titles(request, q="aot ", limit=5)

    # AniList matched an abbreviation the local index cannot, so its titles are returned.
    assert [item.id for item in first.results] == [remote_media.id]
    assert [item.title for item in second.results] == ["Attack on Titan"]
    assert remote_calls["value"] == 1
    assert warmed == [remote_media.id]


@pytest.mark.asyncio
async def test_verify_guess_checks_the_card_character(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services.anilist import MediaCharacters

    def edge(character_id: int, name: str) -> MediaCharacterEdge:
        return MediaCharacterEdge(
            role="MAIN",
            node=Character(
                id=character_id,
                name=CharacterName(full=name, userPreferred=name, native=None),
                image=CharacterImage(large=f"https://cdn.example.com/{character_id}.jpg"),
            ),
        )

    media = make_media(321, "Ensemble Show")
    media.characters = MediaCharacters(edges=[edge(1, "First Lead"), edge(2, "Second Lead")])

    class DummyCache:
        async def remember(self, _key, _ttl, creator):  # type: ignore[override]
            return await creator()

    async def fake_get_cache(_url):  # type: ignore[override]
        return DummyCache()

    async def fake_load_media_details(media_id: int, _cache, _settings):
        return media

    async def no_aliases(_session, _character_id):  # type: ignore[override]
        return []

    monkeypatch.setattr(puzzles_router, "get_cache", fake_get_cache)
    monkeypatch.setattr(puzzle_engine, "_load_media_details", fake_load_media_details)
    monkeypatch.setattr(character_index, "load_character_aliases", no_aliases)

    # The second card's character, with the anime left blank.
    response = await puzzles_router.verify_guess(
        GuessVerificationPayload(media_id=321, guess="", character_guess="second lead", target_character_id=2)
    )
    assert response.character_match is True
    assert response.anime_match is False
    assert response.character == "Second Lead"

    wrong_card = await puzzles_router.verify_guess(
        GuessVerificationPayload(media_id=321, guess="Ensemble Show", character_guess="First Lead", target_character_id=2)
    )
    assert wrong_card.anime_match is True
    assert wrong_card.character_match is False

    with pytest.raises(Exception):
        await puzzles_router.verify_guess(
            GuessVerificationPayload(media_id=321, guess="x", character_guess="y", target_character_id=99)
        )
