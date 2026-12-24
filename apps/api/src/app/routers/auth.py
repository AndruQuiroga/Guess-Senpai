from __future__ import annotations

import time
from typing import Optional
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse

from ..core.config import settings
from ..services import anilist
from ..services.redirects import safe_redirect
from ..services.session import SessionData, get_session_manager


router = APIRouter(prefix="/auth/anilist", tags=["auth"])

# As long as AniList's own logins last, which is what sessions used to follow.
SESSION_LIFETIME_SECONDS = 365 * 24 * 60 * 60


def _require_oauth_config() -> None:
    if not (settings.anilist_client_id and settings.anilist_client_secret and settings.anilist_redirect_uri):
        raise HTTPException(status_code=500, detail="AniList OAuth is not configured")


@router.get("/login")
async def login(redirect_to: Optional[str] = Query(default=None)) -> RedirectResponse:
    _require_oauth_config()
    manager = await get_session_manager()
    state = await manager.issue_state(redirect_to)
    params = {
        "client_id": settings.anilist_client_id,
        "redirect_uri": str(settings.anilist_redirect_uri),
        "response_type": "code",
        "state": state,
    }
    authorize_url = f"https://anilist.co/api/v2/oauth/authorize?{urlencode(params)}"
    return RedirectResponse(authorize_url)


@router.get("/callback")
async def callback(code: str, state: str) -> RedirectResponse:
    _require_oauth_config()
    manager = await get_session_manager()
    state_data = await manager.consume_state(state)
    if not state_data:
        raise HTTPException(status_code=400, detail="Invalid or expired state parameter")

    try:
        token_response = await anilist.exchange_code_for_token(
            code=code,
            client_id=settings.anilist_client_id,
            client_secret=settings.anilist_client_secret,
            redirect_uri=str(settings.anilist_redirect_uri),
        )
        user = await anilist.fetch_viewer(token_response.access_token)
    except (anilist.AniListError, httpx.HTTPError):
        raise HTTPException(status_code=502, detail="AniList login could not be completed. Start sign-in again.") from None
    user_id = user.get("id")
    if not user_id:
        raise HTTPException(status_code=502, detail="AniList authenticated user is unavailable")

    now = time.time()
    avatar = None
    avatar_dict = user.get("avatar") if isinstance(user.get("avatar"), dict) else None
    if avatar_dict:
        avatar = avatar_dict.get("large") or avatar_dict.get("medium")

    # The AniList login is used once, above, to learn who signed in. It is
    # deliberately not part of the session and is never stored.
    session_data = SessionData(
        user_id=user_id,
        username=user.get("name"),
        avatar=avatar,
        expires_at=now + SESSION_LIFETIME_SECONDS,
        created_at=now,
    )
    signed_session = await manager.issue_session(session_data)

    site_url = str(settings.frontend_base_url or "http://localhost:3000")
    response = RedirectResponse(safe_redirect(state_data.redirect_to, site_url))
    response.set_cookie(
        "guesssenpai_session",
        signed_session,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
        max_age=SESSION_LIFETIME_SECONDS,
    )
    return response


@router.post("/logout")
async def logout(request: Request) -> JSONResponse:
    session_cookie = request.cookies.get("guesssenpai_session")
    if session_cookie:
        manager = await get_session_manager()
        await manager.revoke_session(session_cookie)
    response = JSONResponse({"ok": True})
    response.delete_cookie("guesssenpai_session")
    return response


@router.get("/me")
async def current_user(request: Request) -> JSONResponse:
    session_cookie = request.cookies.get("guesssenpai_session")
    if not session_cookie:
        return JSONResponse({"authenticated": False})
    manager = await get_session_manager()
    session = await manager.get_session(session_cookie)
    if not session:
        return JSONResponse({"authenticated": False})
    return JSONResponse(
        {
            "authenticated": True,
            "user": {
                "id": session.user_id,
                "username": session.username,
                "avatar": session.avatar,
            },
        }
    )
