-- W6-M4 incremental migration: chapter scene_type tag & volume checkpoint report.
-- Protected contracts/schema.sql is untouched; strictly idempotent DDL.

ALTER TABLE chapters
    ADD COLUMN IF NOT EXISTS scene_type TEXT NOT NULL DEFAULT '';

ALTER TABLE book_volumes
    ADD COLUMN IF NOT EXISTS checkpoint_report JSONB NOT NULL DEFAULT '{}'::jsonb;
