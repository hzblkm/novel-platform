-- =============================================================================
-- Novel Platform — canonical relational schema
-- Loaded by docker-compose via /docker-entrypoint-initdb.d/01_schema.sql
-- PostgreSQL 16 + pgvector (VECTOR(1024) / BGE-M3, BYOK-decoupled)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- updated_at maintenance -------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. workspaces (system configuration table: no workspace_id by design) -------
CREATE TABLE IF NOT EXISTS workspaces (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL UNIQUE,
    owner_id    UUID NOT NULL,
    settings    JSONB NOT NULL DEFAULT '{}'::jsonb,
    version     INTEGER NOT NULL DEFAULT 1,
    created_by  UUID NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_workspaces_updated_at ON workspaces;
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON workspaces
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. workspace_members ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS workspace_members (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member',
    version      INTEGER NOT NULL DEFAULT 1,
    created_by   UUID NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace ON workspace_members(workspace_id);
DROP TRIGGER IF EXISTS trg_workspace_members_updated_at ON workspace_members;
CREATE TRIGGER trg_workspace_members_updated_at BEFORE UPDATE ON workspace_members
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. books ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS books (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    author          TEXT NOT NULL DEFAULT '',
    genre           TEXT NOT NULL DEFAULT '',
    target_words    INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'draft',
    locked_entities     JSONB NOT NULL DEFAULT '{}'::jsonb,
    writing_skill_slots JSONB NOT NULL DEFAULT '{}'::jsonb,
    archived_entities   JSONB NOT NULL DEFAULT '{}'::jsonb,
    pinned_entities     JSONB NOT NULL DEFAULT '{}'::jsonb,
    version             INTEGER NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_books_workspace ON books(workspace_id);
DROP TRIGGER IF EXISTS trg_books_updated_at ON books;
CREATE TRIGGER trg_books_updated_at BEFORE UPDATE ON books
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. chapters ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chapters (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id      UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    num          INTEGER NOT NULL CHECK (num > 0),
    title        TEXT NOT NULL DEFAULT '',
    content      TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'draft',       -- draft | published
    is_published BOOLEAN NOT NULL DEFAULT false,
    word_count   INTEGER NOT NULL DEFAULT 0,
    version      INTEGER NOT NULL DEFAULT 1,
    created_by   UUID NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (book_id, num)
);
CREATE INDEX IF NOT EXISTS idx_chapters_workspace ON chapters(workspace_id);
CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id);
DROP TRIGGER IF EXISTS trg_chapters_updated_at ON chapters;
CREATE TRIGGER trg_chapters_updated_at BEFORE UPDATE ON chapters
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. fact_snapshots ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fact_snapshots (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id      UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_num  INTEGER NOT NULL CHECK (chapter_num > 0),
    facts        JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_dirty     BOOLEAN NOT NULL DEFAULT false,       -- set true when later chapters are rewritten
    version      INTEGER NOT NULL DEFAULT 1,
    created_by   UUID NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (book_id, chapter_num)
);
CREATE INDEX IF NOT EXISTS idx_fact_snapshots_workspace ON fact_snapshots(workspace_id);
CREATE INDEX IF NOT EXISTS idx_fact_snapshots_dirty ON fact_snapshots(book_id, is_dirty);
DROP TRIGGER IF EXISTS trg_fact_snapshots_updated_at ON fact_snapshots;
CREATE TRIGGER trg_fact_snapshots_updated_at BEFORE UPDATE ON fact_snapshots
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. open_loops ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS open_loops (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),  -- API path parameter: loop_id
    workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id          UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    code             TEXT NOT NULL,
    title            TEXT NOT NULL DEFAULT '',
    description      TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL DEFAULT 'open',                -- open | resolved | abandoned
    opened_chapter   INTEGER,
    closed_chapter   INTEGER,
    archived         BOOLEAN NOT NULL DEFAULT false,
    archived_at      TIMESTAMPTZ,
    pinned           BOOLEAN NOT NULL DEFAULT false,
    version          INTEGER NOT NULL DEFAULT 1,
    created_by       UUID NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (book_id, code)
);
CREATE INDEX IF NOT EXISTS idx_open_loops_workspace ON open_loops(workspace_id);
CREATE INDEX IF NOT EXISTS idx_open_loops_book ON open_loops(book_id);
DROP TRIGGER IF EXISTS trg_open_loops_updated_at ON open_loops;
CREATE TRIGGER trg_open_loops_updated_at BEFORE UPDATE ON open_loops
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. lore_chunks ---------------------------------------------------------------
-- content_segmented is written by the application layer after jieba tokenization.
-- tsv is a STORED generated column over the segmented text (GIN-indexed).
-- embedding is fixed to 1024 dims (BGE-M3) and is independent of BYOK LLM keys.
CREATE TABLE IF NOT EXISTS lore_chunks (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id           UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_id        UUID,
    chapter_num       INTEGER,
    content           TEXT NOT NULL,
    content_segmented TEXT NOT NULL DEFAULT '',
    tsv               TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content_segmented)) STORED,
    embedding         VECTOR(1024),
    metadata          JSONB NOT NULL DEFAULT '{}'::jsonb,
    version           INTEGER NOT NULL DEFAULT 1,
    created_by        UUID NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lore_chunks_workspace ON lore_chunks(workspace_id);
CREATE INDEX IF NOT EXISTS idx_lore_chunks_book ON lore_chunks(book_id);
CREATE INDEX IF NOT EXISTS idx_lore_chunks_tsv_gin ON lore_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS idx_lore_chunks_embedding_hnsw
    ON lore_chunks USING hnsw (embedding vector_cosine_ops);
DROP TRIGGER IF EXISTS trg_lore_chunks_updated_at ON lore_chunks;
CREATE TRIGGER trg_lore_chunks_updated_at BEFORE UPDATE ON lore_chunks
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. workflows — the single source of truth for state machines and resumable artifacts
CREATE TABLE IF NOT EXISTS workflows (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id   UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id        UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_num    INTEGER NOT NULL,
    kind           TEXT NOT NULL DEFAULT 'write_next_chapter',
    status         TEXT NOT NULL DEFAULT 'pending',  -- pending|running|waiting_confirm|completed|failed|cancelled|rolled_back
    current_step   TEXT NOT NULL DEFAULT 'init',
    step_artifacts JSONB NOT NULL DEFAULT '{}'::jsonb,
    error          TEXT,
    version        INTEGER NOT NULL DEFAULT 1,
    created_by     UUID NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_workflows_workspace ON workflows(workspace_id);
CREATE INDEX IF NOT EXISTS idx_workflows_status ON workflows(status);
DROP TRIGGER IF EXISTS trg_workflows_updated_at ON workflows;
CREATE TRIGGER trg_workflows_updated_at BEFORE UPDATE ON workflows
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 9. user_api_keys — BYOK keys stored only as AES-256-GCM ciphertext -----------
CREATE TABLE IF NOT EXISTS user_api_keys (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id       UUID NOT NULL,
    provider      TEXT NOT NULL,
    key_name      TEXT NOT NULL DEFAULT 'default',
    encrypted_key BYTEA NOT NULL,
    nonce         BYTEA NOT NULL,
    is_active     BOOLEAN NOT NULL DEFAULT true,
    version       INTEGER NOT NULL DEFAULT 1,
    created_by    UUID NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, user_id, provider, key_name)
);
CREATE INDEX IF NOT EXISTS idx_user_api_keys_workspace ON user_api_keys(workspace_id);
DROP TRIGGER IF EXISTS trg_user_api_keys_updated_at ON user_api_keys;
CREATE TRIGGER trg_user_api_keys_updated_at BEFORE UPDATE ON user_api_keys
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 10. pending_confirmations — P0 conflict queue (continuity / locked_violation)
CREATE TABLE IF NOT EXISTS pending_confirmations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id         UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_num     INTEGER NOT NULL CHECK (chapter_num > 0),
    source          TEXT NOT NULL DEFAULT 'continuity',  -- continuity | resync | deslop | manual
    conflict_type   TEXT NOT NULL,                       -- timeline_regression | counter_regression | state_conflict | locked_violation | ...
    ledger_path     TEXT NOT NULL DEFAULT '',
    ledger_truth    JSONB NOT NULL DEFAULT '{}'::jsonb,
    paragraph_index INTEGER NOT NULL DEFAULT -1,
    excerpt_before  TEXT NOT NULL DEFAULT '',
    excerpt_hit     TEXT NOT NULL DEFAULT '',
    excerpt_after   TEXT NOT NULL DEFAULT '',
    message         TEXT NOT NULL DEFAULT '',
    severity        TEXT NOT NULL DEFAULT 'error',       -- error | warning
    status          TEXT NOT NULL DEFAULT 'pending',     -- pending | accepted | rejected
    workflow_id     UUID,
    locked_entity   TEXT,
    resolution_note TEXT NOT NULL DEFAULT '',
    resolved_by     UUID,
    resolved_at     TIMESTAMPTZ,
    version         INTEGER NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pending_confirmations_book_status
    ON pending_confirmations(book_id, status);
CREATE INDEX IF NOT EXISTS idx_pending_confirmations_book_chapter
    ON pending_confirmations(book_id, chapter_num);
CREATE INDEX IF NOT EXISTS idx_pending_confirmations_workflow
    ON pending_confirmations(workflow_id)
    WHERE workflow_id IS NOT NULL;
DROP TRIGGER IF EXISTS trg_pending_confirmations_updated_at ON pending_confirmations;
CREATE TRIGGER trg_pending_confirmations_updated_at BEFORE UPDATE ON pending_confirmations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 11. writing_skills — P1-5/P1-7 workspace writing skill assets & style_metrics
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
);
CREATE INDEX IF NOT EXISTS idx_writing_skills_workspace_slot
    ON writing_skills(workspace_id, slot);
DROP TRIGGER IF EXISTS trg_writing_skills_updated_at ON writing_skills;
CREATE TRIGGER trg_writing_skills_updated_at BEFORE UPDATE ON writing_skills
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 12. book_volumes — L2 volume plans (synced from v15/0001 + v18/0004 + v21/0007 archive columns)
CREATE TABLE IF NOT EXISTS book_volumes (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id           UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    created_by        UUID NOT NULL,
    version           INTEGER NOT NULL DEFAULT 1,
    volume_num        INTEGER NOT NULL,
    title             VARCHAR(200) NOT NULL,
    chapter_start     INTEGER NOT NULL DEFAULT 1,
    chapter_end       INTEGER NOT NULL DEFAULT 100,
    summary           TEXT NOT NULL DEFAULT '',
    climax_design     TEXT NOT NULL DEFAULT '',
    planned_loops     JSONB NOT NULL DEFAULT '[]'::jsonb,
    checkpoint_report JSONB NOT NULL DEFAULT '{}'::jsonb,
    status            VARCHAR(20) NOT NULL DEFAULT 'planned'
                      CHECK (status IN ('planned', 'writing', 'completed')),
    archived          BOOLEAN NOT NULL DEFAULT false,
    archived_at       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (book_id, volume_num)
);
CREATE INDEX IF NOT EXISTS idx_book_volumes_ws_book
    ON book_volumes(workspace_id, book_id, volume_num);
DROP TRIGGER IF EXISTS trg_book_volumes_updated_at ON book_volumes;
CREATE TRIGGER trg_book_volumes_updated_at BEFORE UPDATE ON book_volumes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
