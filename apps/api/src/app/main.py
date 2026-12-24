from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .core.config import settings
from .core.database import register_database
from .routers import auth, health, live, notifications, profile, puzzles
from .services.daily_publisher import register_publisher_shutdown, register_publisher_startup


def create_app() -> FastAPI:
    app = FastAPI(title="GuessSenpai API", version="0.1.0")

    origins = [str(origin).rstrip("/") for origin in settings.cors_origins or []]

    if settings.frontend_base_url:
        frontend_origin = str(settings.frontend_base_url).rstrip("/")
        if frontend_origin and frontend_origin not in origins:
            origins.append(frontend_origin)

    if not origins:
        origins = ["*"]

    allow_origins = ["*"] if "*" in origins else origins

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router, prefix="/health", tags=["health"])
    app.include_router(puzzles.router, prefix="/puzzles", tags=["puzzles"])
    if settings.notifications_enabled:
        app.include_router(notifications.router, prefix="/notifications", tags=["notifications"])
    app.include_router(profile.router, prefix="/profile", tags=["profile"])
    if settings.live_rooms_enabled:
        app.include_router(live.router, prefix="/live", tags=["live"])
    app.include_router(auth.router)

    # Hooks run in this order: the publisher stops before the database closes,
    # and starts once the database is ready.
    register_publisher_shutdown(app)
    register_database(app)
    register_publisher_startup(app)

    return app


app = create_app()


# The publisher runs in the background: upstream metadata/media work must not
# block startup, health checks or unrelated routes.
