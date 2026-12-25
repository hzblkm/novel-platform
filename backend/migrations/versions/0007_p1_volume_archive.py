"""P1-6 volume/entity/loop archive & pin flags for long-novel context denoising.

Revision ID: 0007_p1_volume_archive
Revises: 0006_p1_writing_skills
Create Date: 2026-12-25
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0007_p1_volume_archive"
down_revision: Union[str, None] = "0006_p1_writing_skills"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE book_volumes ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE book_volumes ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ",
    "ALTER TABLE open_loops ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE open_loops ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ",
    "ALTER TABLE open_loops ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS archived_entities JSONB NOT NULL DEFAULT '{}'::jsonb",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS pinned_entities JSONB NOT NULL DEFAULT '{}'::jsonb",
)

DOWNGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE books DROP COLUMN IF EXISTS pinned_entities",
    "ALTER TABLE books DROP COLUMN IF EXISTS archived_entities",
    "ALTER TABLE open_loops DROP COLUMN IF EXISTS pinned",
    "ALTER TABLE open_loops DROP COLUMN IF EXISTS archived_at",
    "ALTER TABLE open_loops DROP COLUMN IF EXISTS archived",
    "ALTER TABLE book_volumes DROP COLUMN IF EXISTS archived_at",
    "ALTER TABLE book_volumes DROP COLUMN IF EXISTS archived",
)


def upgrade() -> None:
    for statement in UPGRADE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE_STATEMENTS:
        op.execute(statement)
