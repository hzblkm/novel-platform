-- P0 incremental migration: pending_confirmations queue + books.locked_entities.
-- Protected contracts/schema.sql is untouched; strictly idempotent DDL.

ALTER TABLE books
    ADD COLUMN IF NOT EXISTS locked_entities JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS pending_confirmations (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    book_id         UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_num     INTEGER NOT NULL CHECK (chapter_num > 0),
    source          TEXT NOT NULL DEFAULT 'continuity',
    conflict_type   TEXT NOT NULL,
    ledger_path     TEXT NOT NULL DEFAULT '',
    ledger_truth    JSONB NOT NULL DEFAULT '{}'::jsonb,
    paragraph_index INTEGER NOT NULL DEFAULT -1,
    excerpt_before  TEXT NOT NULL DEFAULT '',
    excerpt_hit     TEXT NOT NULL DEFAULT '',
    excerpt_after   TEXT NOT NULL DEFAULT '',
    message         TEXT NOT NULL DEFAULT '',
    severity        TEXT NOT NULL DEFAULT 'error',
    status          TEXT NOT NULL DEFAULT 'pending',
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
