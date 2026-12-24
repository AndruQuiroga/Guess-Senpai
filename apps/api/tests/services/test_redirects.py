import pytest

from app.services.redirects import safe_redirect

SITE = "https://guess.test/"
HOME = "https://guess.test"


@pytest.mark.parametrize(
    "target, expected",
    [
        ("/", "https://guess.test/"),
        ("/archive/2026-10-13?mode=anidle#top", "https://guess.test/archive/2026-10-13?mode=anidle#top"),
        ("https://guess.test/games", "https://guess.test/games"),
        ("https://GUESS.test:443/games", "https://guess.test/games"),
    ],
)
def test_pages_on_our_site_are_kept(target, expected):
    assert safe_redirect(target, SITE) == expected


@pytest.mark.parametrize(
    "target",
    [
        None,
        "",
        "games",
        "https://evil.test/",
        "http://guess.test/",
        "https://guess.test:8443/",
        "https://guess.test.evil.test/",
        "https://guess.test@evil.test/",
        "https://user@guess.test/",
        "//evil.test/",
        "/\\evil.test",
        "\\\\evil.test",
        "/\t/evil.test",
        " https://evil.test",
        "javascript:alert(1)",
        "data:text/html,x",
        "https://[broken",
        "https://guess.test:port/",
        "/games\r\nSet-Cookie: x=1",
    ],
)
def test_everything_else_goes_home(target):
    assert safe_redirect(target, SITE) == HOME


def test_extra_slashes_never_become_another_host():
    assert safe_redirect("https://guess.test//evil.test", SITE) == "https://guess.test/evil.test"
    assert safe_redirect("///evil.test", SITE) == "https://guess.test/evil.test"
