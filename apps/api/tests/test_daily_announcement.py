"""One Discord post per day, whatever restarts or fails, and never the webhook URL in a log."""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from pydantic import HttpUrl, SecretStr

from app.core.config import Settings
from app.core.database import get_session_factory
from app.db.models import DailyPuzzleSet
from app.services import daily_announcement, daily_publisher
from test_daily_outages import _get, _refused, _stored, _themes, _today, _working_themes, pool  # noqa: F401

TOKEN = "very-secret-token"
WEBHOOK = f"https://discord.test/api/webhooks/123/{TOKEN}"


def _at(minutes: float) -> datetime:
    return datetime.combine(_today(), datetime.min.time(), tzinfo=timezone.utc) + timedelta(minutes=minutes)


async def _store(day=None) -> None:
    day = day or _today()
    async with get_session_factory()() as session:
        session.add(
            DailyPuzzleSet(
                puzzle_date=day,
                reset_at=datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc),
                rules_version="2",
                content={"answer": "Secret Anime"},
                available_modes=["anidle", "poster_zoomed"],
            )
        )
        await session.commit()


@pytest.fixture
def discord(monkeypatch):
    """A fake Discord: queued answers first, then success."""

    class Discord:
        def __init__(self):
            self.requests = []
            self.answers = []

        def __call__(self, request):
            self.requests.append(request)
            answer = self.answers.pop(0) if self.answers else httpx.Response(200, json={"id": "1"})
            if isinstance(answer, Exception):
                raise answer
            return answer

    fake = Discord()
    monkeypatch.setattr(daily_announcement, "_transport", httpx.MockTransport(fake))
    monkeypatch.setattr(daily_announcement.settings, "discord_daily_webhook_url", SecretStr(WEBHOOK))
    monkeypatch.setattr(daily_announcement.settings, "frontend_base_url", HttpUrl("https://play.test"))
    return fake


@pytest.fixture(autouse=True)
def no_leaks(caplog):
    caplog.set_level(logging.DEBUG)
    yield
    for when in ("setup", "call"):
        for record in caplog.get_records(when):
            assert TOKEN not in logging.Formatter().format(record)


def test_off_by_default_and_read_from_a_secret_file(tmp_path, monkeypatch):
    monkeypatch.delenv("DISCORD_DAILY_WEBHOOK_URL", raising=False)
    assert Settings(_env_file=None).discord_daily_webhook_url.get_secret_value() == ""
    (tmp_path / "DISCORD_DAILY_WEBHOOK_URL").write_text(f"{WEBHOOK}\n")
    settings = Settings(_env_file=None, _secrets_dir=tmp_path)
    assert settings.discord_daily_webhook_url.get_secret_value().strip() == WEBHOOK
    assert TOKEN not in repr(settings)


@pytest.mark.asyncio
async def test_nothing_is_claimed_or_posted_while_off(discord, monkeypatch):
    monkeypatch.setattr(daily_announcement.settings, "discord_daily_webhook_url", SecretStr(""))
    await _store()
    assert await daily_announcement.announce_today(_at(1)) is None
    assert not discord.requests and (await _stored(_today())).announced_at is None


@pytest.mark.asyncio
async def test_posts_once_across_restarts(discord):
    await _store()
    for minutes in (1, 2, 3, 4):
        assert await daily_announcement.announce_today(_at(minutes)) is None
    assert len(discord.requests) == 1
    assert discord.requests[0].url.params["wait"] == "true"
    payload = json.loads(discord.requests[0].content)
    assert payload["allowed_mentions"] == {"parse": []}
    assert set(payload) == {"content", "allowed_mentions"}
    content = payload["content"]
    assert f"{_today().day} {_today():%B}" in content and "https://play.test" in content
    assert "Anidle" in content and "Poster Zoomed" in content and "Secret Anime" not in content


@pytest.mark.asyncio
async def test_only_today_and_only_within_the_window(discord):
    await _store(_today() - timedelta(days=1))
    assert await daily_announcement.announce_today(_at(1)) is None
    await _store()
    assert await daily_announcement.announce_today(_at(121)) is None
    assert not discord.requests and (await _stored(_today())).announced_at is None
    await daily_announcement.announce_today(_at(119))
    assert len(discord.requests) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("answer", "wait"),
    [
        (httpx.ConnectError(f"cannot reach {WEBHOOK}"), 180),
        (httpx.ConnectTimeout(f"cannot reach {WEBHOOK}"), 180),
        (httpx.Response(404, text=WEBHOOK), 180),
        (httpx.Response(429, json={"retry_after": 12.5}), 12.5),
        (httpx.Response(429, headers={"Retry-After": "40"}, text="busy"), 40),
        (httpx.Response(429, json={"retry_after": 0}), 5),
    ],
    ids=["refused", "connect-timeout", "404", "429-body", "429-header", "429-zero"],
)
async def test_a_refused_post_is_retried(discord, answer, wait):
    await _store()
    discord.answers = [answer]
    assert await daily_announcement.announce_today(_at(1)) == wait
    assert (await _stored(_today())).announced_at is None
    assert await daily_announcement.announce_today(_at(5)) is None
    assert len(discord.requests) == 2 and (await _stored(_today())).announced_at is not None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "answer",
    [
        httpx.ReadTimeout(f"no answer from {WEBHOOK}"),
        httpx.RemoteProtocolError(f"{WEBHOOK} hung up"),
        httpx.Response(502),
        httpx.Response(429, json={"retry_after": 90_000}),
    ],
    ids=["read-timeout", "disconnected", "502", "very-long-429"],
)
async def test_an_unclear_or_hopeless_post_is_not_repeated(discord, answer):
    await _store()
    discord.answers = [answer]
    for minutes in (1, 5):
        assert await daily_announcement.announce_today(_at(minutes)) is None
    assert len(discord.requests) == 1


@pytest.mark.asyncio
async def test_a_slow_webhook_is_cut_off(discord, monkeypatch):
    async def hang(request):
        await asyncio.sleep(30)

    monkeypatch.setattr(daily_announcement, "_transport", httpx.MockTransport(hang))
    monkeypatch.setattr(daily_announcement, "SEND_LIMIT_SECONDS", 0.05)
    await _store()
    assert await asyncio.wait_for(daily_announcement.announce_today(_at(1)), timeout=5) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("url", [f"not a url {TOKEN}", f"https://discord.test:port/{TOKEN}"])
async def test_a_broken_webhook_url_is_harmless(discord, monkeypatch, url):
    monkeypatch.setattr(daily_announcement, "_transport", None)
    monkeypatch.setattr(daily_announcement.settings, "discord_daily_webhook_url", SecretStr(url))
    await _store()
    assert await daily_announcement.announce_today(_at(1)) == daily_announcement.RETRY_SECONDS


def _clock(monkeypatch, minutes: float) -> None:
    """Fix the time the publisher and the announcement see."""
    now = _at(minutes)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now

    monkeypatch.setattr(daily_publisher, "datetime", Clock)
    monkeypatch.setattr(daily_announcement, "datetime", Clock)


@pytest.mark.asyncio
async def test_the_publisher_announces_and_wakes_up_for_a_retry(pool, discord, monkeypatch):  # noqa: F811
    _themes(monkeypatch, _working_themes)
    discord.answers = [httpx.ConnectError("refused")]
    _clock(monkeypatch, 1)
    assert await daily_publisher.look() == daily_announcement.RETRY_SECONDS
    assert await _stored(_today()) is not None
    _clock(monkeypatch, 4)
    assert await daily_publisher.look() == daily_publisher.MAX_SLEEP_SECONDS
    assert len(discord.requests) == 2


@pytest.mark.asyncio
async def test_a_set_built_by_a_visitor_is_announced(pool, discord, monkeypatch):  # noqa: F811
    _themes(monkeypatch, _refused)
    _clock(monkeypatch, 1)
    assert await daily_publisher.look() == daily_publisher.RETRY_SECONDS
    assert not discord.requests
    assert (await _get("/puzzles/today")).status_code == 200
    _clock(monkeypatch, 4)
    await daily_publisher.look()
    assert len(discord.requests) == 1
