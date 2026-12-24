from __future__ import annotations

from fastapi.middleware.cors import CORSMiddleware

from app import main as app_main


def _get_cors_options(app_main_module) -> dict:
    app = app_main_module.create_app()
    for middleware in app.user_middleware:
        if middleware.cls is CORSMiddleware:
            return middleware.kwargs
    raise AssertionError("CORS middleware not configured")


def test_frontend_base_url_is_added_to_cors_origins(monkeypatch):
    class DummySettings:
        def __init__(self) -> None:
            self.cors_origins = ["https://api.example"]
            self.frontend_base_url = "https://frontend.example"
            self.notifications_enabled = False
            self.live_rooms_enabled = False

    custom_settings = DummySettings()

    monkeypatch.setattr(app_main, "settings", custom_settings)
    monkeypatch.setattr(app_main, "register_database", lambda app: None)

    cors_options = _get_cors_options(app_main)

    assert "https://frontend.example" in cors_options["allow_origins"]


def test_unfinished_features_are_off_unless_switched_on(monkeypatch):
    def paths():
        return {getattr(route, "path", "") for route in app_main.create_app().routes}

    unfinished = {"/notifications/subscribe", "/notifications/unsubscribe", "/live/lobby/{slug}/{lobby_id}", "/live/match/{slug}/{match_id}"}
    assert not unfinished & paths()
    monkeypatch.setattr(app_main.settings, "notifications_enabled", True)
    monkeypatch.setattr(app_main.settings, "live_rooms_enabled", True)
    assert unfinished <= paths()
