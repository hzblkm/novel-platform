-- =============================================================================
-- Novel Platform v1.7 — Evidence-Backed Book Templates Library
-- Idempotent PostgreSQL 16 DDL (reuses set_updated_at() from contracts/schema.sql)
-- =============================================================================

CREATE TABLE IF NOT EXISTS book_templates (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id              UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    created_by                UUID,
    version                   INTEGER NOT NULL DEFAULT 1,
    name                      VARCHAR(200) NOT NULL,
    platform_target           VARCHAR(20) NOT NULL
                              CHECK (platform_target IN ('fanqie', 'qidian', 'custom')),
    subgenre                  VARCHAR(120) NOT NULL,
    source_type               VARCHAR(32) NOT NULL
                              CHECK (source_type IN ('radar_verified', 'deconstruct_verified', 'classic_proven')),
    evidence_meta             JSONB NOT NULL DEFAULT '{}'::jsonb,
    verified_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_evergreen              BOOLEAN NOT NULL DEFAULT false,
    structure_skeleton        JSONB NOT NULL DEFAULT '{}'::jsonb,
    default_profile_preset    VARCHAR(64) NOT NULL DEFAULT 'fanqie_gaowu_v1',
    default_profile_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                    VARCHAR(20) NOT NULL DEFAULT 'published'
                              CHECK (status IN ('draft', 'published', 'archived')),
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_book_templates_ws_status
    ON book_templates (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_book_templates_platform_source
    ON book_templates (platform_target, source_type);

DROP TRIGGER IF EXISTS trg_book_templates_updated_at ON book_templates;
CREATE TRIGGER trg_book_templates_updated_at BEFORE UPDATE ON book_templates
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
