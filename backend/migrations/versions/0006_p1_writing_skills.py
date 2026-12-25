"""P1-5 writing_skills table and books.writing_skill_slots column.

Revision ID: 0006_p1_writing_skills
Revises: 0005_p0_pending_locked_rollback
Create Date: 2026-12-25
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0006_p1_writing_skills"
down_revision: Union[str, None] = "0005_p0_pending_locked_rollback"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS writing_skill_slots JSONB NOT NULL DEFAULT '{}'::jsonb",
    """
    CREATE TABLE IF NOT EXISTS writing_skills (
        id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name            TEXT NOT NULL,
        slot            TEXT NOT NULL CHECK (slot IN ('outline_rhythm', 'prose_dialogue', 'deslop_polish')),
        description     TEXT NOT NULL DEFAULT '',
        source_filename TEXT NOT NULL DEFAULT '',
        source_format   TEXT NOT NULL DEFAULT 'md' CHECK (source_format IN ('md', 'txt', 'zip')),
        content         TEXT NOT NULL DEFAULT '',
        references_text TEXT NOT NULL DEFAULT '',
        token_estimate  INTEGER NOT NULL DEFAULT 0,
        is_truncated    BOOLEAN NOT NULL DEFAULT false,
        metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
        version         INTEGER NOT NULL DEFAULT 1,
        created_by      UUID NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_writing_skills_workspace_slot ON writing_skills(workspace_id, slot)",
    "DROP TRIGGER IF EXISTS trg_writing_skills_updated_at ON writing_skills",
    """
    CREATE TRIGGER trg_writing_skills_updated_at BEFORE UPDATE ON writing_skills
        FOR EACH ROW EXECUTE FUNCTION set_updated_at()
    """,
)

DOWNGRADE_STATEMENTS: tuple[str, ...] = (
    "DROP TABLE IF EXISTS writing_skills",
    "ALTER TABLE books DROP COLUMN IF EXISTS writing_skill_slots",
)


def upgrade() -> None:
    for statement in UPGRADE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE_STATEMENTS:
        op.execute(statement)
