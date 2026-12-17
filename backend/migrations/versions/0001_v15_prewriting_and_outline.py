"""v1.5 prewriting and three-tier outline schema extension.

Revision ID: 0001_v15_outline
Revises: None
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0001_v15_outline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS planning_kits (
        id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id         UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        book_id              UUID UNIQUE REFERENCES books(id) ON DELETE CASCADE,
        created_by           UUID NOT NULL,
        version              INTEGER NOT NULL DEFAULT 1,
        source_mode          VARCHAR(30) NOT NULL DEFAULT 'spark_card'
                             CHECK (source_mode IN ('market_radar', 'single_deconstruct', 'forge_remix', 'spark_card', 'smart_import')),
        market_insights      JSONB NOT NULL DEFAULT '{}'::jsonb,
        deconstruction_notes JSONB NOT NULL DEFAULT '{}'::jsonb,
        extracted_style      JSONB NOT NULL DEFAULT '{}'::jsonb,
        blueprint_data       JSONB NOT NULL DEFAULT '{}'::jsonb,
        book_outline         TEXT NOT NULL DEFAULT '',
        status               VARCHAR(20) NOT NULL DEFAULT 'draft'
                             CHECK (status IN ('draft', 'instantiated', 'archived')),
        created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_planning_kits_ws ON planning_kits (workspace_id, status)",
    "DROP TRIGGER IF EXISTS trg_planning_kits_updated_at ON planning_kits",
    """
    CREATE TRIGGER trg_planning_kits_updated_at BEFORE UPDATE ON planning_kits
        FOR EACH ROW EXECUTE FUNCTION set_updated_at()
    """,
    """
    CREATE TABLE IF NOT EXISTS book_volumes (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id       UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        created_by    UUID NOT NULL,
        version       INTEGER NOT NULL DEFAULT 1,
        volume_num    INTEGER NOT NULL,
        title         VARCHAR(200) NOT NULL,
        chapter_start INTEGER NOT NULL DEFAULT 1,
        chapter_end   INTEGER NOT NULL DEFAULT 100,
        summary       TEXT NOT NULL DEFAULT '',
        climax_design TEXT NOT NULL DEFAULT '',
        planned_loops JSONB NOT NULL DEFAULT '[]'::jsonb,
        status        VARCHAR(20) NOT NULL DEFAULT 'planned'
                      CHECK (status IN ('planned', 'writing', 'completed')),
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (book_id, volume_num)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_book_volumes_ws_book ON book_volumes (workspace_id, book_id, volume_num)",
    "DROP TRIGGER IF EXISTS trg_book_volumes_updated_at ON book_volumes",
    """
    CREATE TRIGGER trg_book_volumes_updated_at BEFORE UPDATE ON book_volumes
        FOR EACH ROW EXECUTE FUNCTION set_updated_at()
    """,
    """
    CREATE TABLE IF NOT EXISTS planning_plugins (
        id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        plugin_id       VARCHAR(100) NOT NULL,
        name            VARCHAR(100) NOT NULL,
        category        VARCHAR(30) NOT NULL
                        CHECK (category IN ('ingest', 'deconstruct', 'ideation', 'outline')),
        plugin_version  VARCHAR(30) NOT NULL DEFAULT '1.0.0',
        execution_type  VARCHAR(30) NOT NULL
                        CHECK (execution_type IN ('builtin_skill', 'webhook', 'mcp_tool')),
        manifest        JSONB NOT NULL DEFAULT '{}'::jsonb,
        endpoint_config JSONB NOT NULL DEFAULT '{}'::jsonb,
        is_enabled      BOOLEAN NOT NULL DEFAULT true,
        version         INTEGER NOT NULL DEFAULT 1,
        created_by      UUID NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (workspace_id, plugin_id)
    )
    """,
    "DROP TRIGGER IF EXISTS trg_planning_plugins_updated_at ON planning_plugins",
    """
    CREATE TRIGGER trg_planning_plugins_updated_at BEFORE UPDATE ON planning_plugins
        FOR EACH ROW EXECUTE FUNCTION set_updated_at()
    """,
    """
    ALTER TABLE books
        ADD COLUMN IF NOT EXISTS branch_mode VARCHAR(30) NOT NULL DEFAULT 'A_gold_first'
            CHECK (branch_mode IN ('A_gold_first', 'B_outline_first')),
        ADD COLUMN IF NOT EXISTS custom_style_profile JSONB NOT NULL DEFAULT '{}'::jsonb
    """,
    """
    ALTER TABLE chapters
        ADD COLUMN IF NOT EXISTS beats JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS outline_word_count INTEGER NOT NULL DEFAULT 0
    """,
)

DOWNGRADE_STATEMENTS: tuple[str, ...] = (
    "ALTER TABLE chapters DROP COLUMN IF EXISTS outline_word_count, DROP COLUMN IF EXISTS beats",
    "ALTER TABLE books DROP COLUMN IF EXISTS custom_style_profile, DROP COLUMN IF EXISTS branch_mode",
    "DROP TRIGGER IF EXISTS trg_planning_plugins_updated_at ON planning_plugins",
    "DROP TABLE IF EXISTS planning_plugins",
    "DROP TRIGGER IF EXISTS trg_book_volumes_updated_at ON book_volumes",
    "DROP TABLE IF EXISTS book_volumes",
    "DROP TRIGGER IF EXISTS trg_planning_kits_updated_at ON planning_kits",
    "DROP TABLE IF EXISTS planning_kits",
)


def upgrade() -> None:
    for statement in UPGRADE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE_STATEMENTS:
        op.execute(statement)
