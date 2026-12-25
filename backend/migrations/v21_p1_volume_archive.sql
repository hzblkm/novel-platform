-- P1-6 incremental migration: volume & entity/loop soft-archive flags for context denoising.
-- Protected contracts/schema.sql is untouched; strictly idempotent DDL.
-- Archiving NEVER deletes historical data or overrides locked core cards.

ALTER TABLE book_volumes
    ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE open_loops
    ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE books
    ADD COLUMN IF NOT EXISTS archived_entities JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS pinned_entities JSONB NOT NULL DEFAULT '{}'::jsonb;
