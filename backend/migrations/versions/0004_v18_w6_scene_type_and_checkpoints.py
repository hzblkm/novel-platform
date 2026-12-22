"""v1.8 W6 chapter scene_type tag and volume checkpoint report.

Revision ID: 0004_v18_w6_scene_type_and_checkpoints
Revises: 0003_v17_book_templates
Create Date: 2026-12-22
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0004_v18_w6_scene_type_and_checkpoints"
down_revision: Union[str, None] = "0003_v17_book_templates"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS scene_type TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE book_volumes ADD COLUMN IF NOT EXISTS checkpoint_report JSONB NOT NULL DEFAULT '{}'::jsonb",
)

DOWNGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE book_volumes DROP COLUMN IF EXISTS checkpoint_report",
    "ALTER TABLE chapters DROP COLUMN IF EXISTS scene_type",
)


def upgrade() -> None:
    for statement in UPGRADE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE_STATEMENTS:
        op.execute(statement)
