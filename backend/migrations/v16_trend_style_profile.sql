-- =============================================================================
-- Novel Platform v1.6 — Trend & Style Profile Contract Layer & Style Dirty Flow
-- Idempotent PostgreSQL 16 DDL (reuses set_updated_at() from contracts/schema.sql)
-- =============================================================================

-- 1. trend_style_profiles: versioned strategy & style contract decoupled from ledger
CREATE TABLE IF NOT EXISTS trend_style_profiles (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    created_by       UUID NOT NULL,
    version          INTEGER NOT NULL DEFAULT 1,
    name             VARCHAR(200) NOT NULL,
    preset_key       VARCHAR(64),
    source_kit_id    UUID REFERENCES planning_kits(id) ON DELETE SET NULL,
    platform_target  VARCHAR(20) NOT NULL
                     CHECK (platform_target IN ('fanqie', 'qidian', 'custom')),
    premise_contract JSONB NOT NULL DEFAULT '{}'::jsonb,
    pacing_contract  JSONB NOT NULL DEFAULT '{}'::jsonb,
    style_lexicon    JSONB NOT NULL DEFAULT '{}'::jsonb,
    status           VARCHAR(20) NOT NULL DEFAULT 'active'
                     CHECK (status IN ('draft', 'active', 'archived')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trend_profiles_ws_status
    ON trend_style_profiles (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_trend_profiles_ws_platform
    ON trend_style_profiles (workspace_id, platform_target);
DROP TRIGGER IF EXISTS trg_trend_style_profiles_updated_at ON trend_style_profiles;
CREATE TRIGGER trg_trend_style_profiles_updated_at BEFORE UPDATE ON trend_style_profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. trend_style_profile_revisions: immutable revision audit trail per version bump
CREATE TABLE IF NOT EXISTS trend_style_profile_revisions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id   UUID NOT NULL REFERENCES trend_style_profiles(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    created_by   UUID NOT NULL,
    version      INTEGER NOT NULL,
    change_scope VARCHAR(32) NOT NULL
                 CHECK (change_scope IN ('initial', 'style_lexicon_only', 'premise_or_platform', 'mixed')),
    snapshot     JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (profile_id, version)
);
CREATE INDEX IF NOT EXISTS idx_trend_profile_revisions_ws_profile
    ON trend_style_profile_revisions (workspace_id, profile_id, version DESC);

-- 3. Extend books & chapters (100% NULL/false-compatible for unbound legacy books)
ALTER TABLE books
    ADD COLUMN IF NOT EXISTS trend_profile_id UUID REFERENCES trend_style_profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS trend_profile_version INTEGER;

ALTER TABLE chapters
    ADD COLUMN IF NOT EXISTS style_dirty BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS style_dirty_reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS applied_profile_version INTEGER;
