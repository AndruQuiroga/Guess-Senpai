"""Where a player may be sent after signing in."""
from __future__ import annotations

import re
from typing import Optional
from urllib.parse import urlsplit

DEFAULT_PORTS = {"http": 80, "https": 443}


def safe_redirect(target: Optional[str], site_url: str) -> str:
    """`target` if it is a page on our own site, otherwise the site's front page.

    Accepts a path ("/archive") or a full URL on the same scheme, host and port.
    The answer is always rebuilt on `site_url`, never echoed back.
    """
    home = site_url.rstrip("/")
    # Browsers read "\" as "/" and drop control characters, so "/\evil.test"
    # would leave the site even though it parses as a path.
    if not target or "\\" in target or re.search(r"[\x00-\x20\x7f]", target):
        return home
    try:
        wanted, site = urlsplit(target), urlsplit(home)
        if wanted.scheme or wanted.netloc:
            if wanted.username is not None or wanted.password is not None:
                return home
            if (wanted.scheme, wanted.hostname, wanted.port or DEFAULT_PORTS.get(wanted.scheme)) != (
                site.scheme, site.hostname, site.port or DEFAULT_PORTS.get(site.scheme),
            ):
                return home
        elif not target.startswith("/"):
            return home
    except ValueError:
        return home
    path = "/" + wanted.path.lstrip("/")
    query = f"?{wanted.query}" if wanted.query else ""
    fragment = f"#{wanted.fragment}" if wanted.fragment else ""
    return f"{home}{path}{query}{fragment}"
