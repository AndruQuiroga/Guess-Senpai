"""Record daily completions for streaks, and when a day was announced."""
from alembic import op
import sqlalchemy as sa

revision = "202612240001"
down_revision = "202612230001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "daily_completions",
        sa.Column(
            "user_id",
            sa.BigInteger(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
            autoincrement=False,
        ),
        sa.Column("puzzle_date", sa.Date(), primary_key=True),
        sa.Column("first_completed_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.add_column("daily_puzzle_sets", sa.Column("announced_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_puzzle_sets", "announced_at")
    op.drop_table("daily_completions")
