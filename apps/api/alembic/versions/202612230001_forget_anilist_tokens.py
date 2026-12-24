"""Erase stored AniList logins. The app no longer keeps or reads them.

The columns stay for now, so the previous release can still start after a
rollback. A later release can drop them.
"""
from alembic import op
import sqlalchemy as sa

revision = "202612230001"
down_revision = "202610120002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "UPDATE users SET access_token = '', refresh_token = NULL, refresh_token_expires_at = NULL"
    )
    with op.batch_alter_table("users") as users:
        users.alter_column("access_token", existing_type=sa.Text(), existing_nullable=False, server_default="")
        users.alter_column(
            "access_token_expires_at",
            existing_type=sa.DateTime(timezone=True),
            existing_nullable=False,
            server_default=sa.func.now(),
        )


def downgrade() -> None:
    # The erased logins cannot come back; players sign in again.
    with op.batch_alter_table("users") as users:
        users.alter_column("access_token", existing_type=sa.Text(), existing_nullable=False, server_default=None)
        users.alter_column(
            "access_token_expires_at",
            existing_type=sa.DateTime(timezone=True),
            existing_nullable=False,
            server_default=None,
        )
