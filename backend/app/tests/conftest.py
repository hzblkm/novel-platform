import os
import uuid
from pathlib import Path

# Tests MUST NOT truncate the developer's local database. Use a dedicated DB.
os.environ["DATABASE_URL"] = (
    "postgresql+asyncpg://novel:novel_dev_pass@localhost:5432/novel_test"
)
os.environ.setdefault("LLM_MOCK_MODE", "true")

import asyncpg  # noqa: E402
import httpx  # noqa: E402
import pytest  # noqa: E402

from app.core.deps import get_job_queue, get_store, set_job_queue  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.pipeline.dag import register_inline_handlers  # noqa: E402
from app.repositories.job_queue import InlineJobQueue  # noqa: E402

WORKSPACE_ID = str(uuid.UUID(int=1))
USER_ID = str(uuid.UUID(int=2))
BOOK_ID = str(uuid.UUID(int=3))

TABLES = [
    "writing_skills",
    "pending_confirmations",
    "trend_style_profile_revisions",
    "trend_style_profiles",
    "planning_kits",
    "book_volumes",
    "planning_plugins",
    "workflows",
    "lore_chunks",
    "fact_snapshots",
    "open_loops",
    "chapters",
    "books",
    "workspace_members",
    "user_api_keys",
    "workspaces",
]


@pytest.fixture(scope="session", autouse=True)
async def prepare_test_database():
    admin = await asyncpg.connect(
        "postgresql://novel:novel_dev_pass@localhost:5432/postgres"
    )
    try:
        exists = await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = 'novel_test'")
        if not exists:
            await admin.execute("CREATE DATABASE novel_test")
    finally:
        await admin.close()

    schema = (Path(__file__).resolve().parents[3] / "contracts" / "schema.sql").read_text(
        encoding="utf-8"
    )
    v15_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v15_prewriting_outline.sql"
    ).read_text(encoding="utf-8")
    v16_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v16_trend_style_profile.sql"
    ).read_text(encoding="utf-8")
    v17_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v17_book_templates.sql"
    ).read_text(encoding="utf-8")
    v18_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v18_w6_scene_type_and_checkpoints.sql"
    ).read_text(encoding="utf-8")
    v19_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v19_p0_pending_locked_rollback.sql"
    ).read_text(encoding="utf-8")
    v20_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v20_p1_writing_skills.sql"
    ).read_text(encoding="utf-8")
    v21_migration = (
        Path(__file__).resolve().parents[2] / "migrations" / "v21_p1_volume_archive.sql"
    ).read_text(encoding="utf-8")
    conn = await asyncpg.connect(
        "postgresql://novel:novel_dev_pass@localhost:5432/novel_test"
    )
    try:
        await conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
        await conn.execute(schema)
        await conn.execute(v15_migration)
        await conn.execute(v16_migration)
        await conn.execute(v17_migration)
        await conn.execute(v18_migration)
        await conn.execute(v19_migration)
        await conn.execute(v20_migration)
        await conn.execute(v21_migration)
    finally:
        await conn.close()
    yield


@pytest.fixture(autouse=True)
async def reset_database():
    from app.modules.templates.seeds import ensure_seed_templates

    store = get_store()
    await store.execute("TRUNCATE TABLE " + ", ".join(TABLES) + " CASCADE")
    await store.execute("DELETE FROM book_templates WHERE workspace_id IS NOT NULL")
    await ensure_seed_templates(store)
    await store.execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'dev', :slug, :uid, :uid)",
        {"id": WORKSPACE_ID, "slug": "dev-" + WORKSPACE_ID, "uid": USER_ID},
    )
    queue = InlineJobQueue()
    await register_inline_handlers(queue)
    set_job_queue(queue)
    yield


@pytest.fixture
def queue():
    return get_job_queue()


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
def headers():
    return {"X-Workspace-ID": WORKSPACE_ID, "X-User-ID": USER_ID}


@pytest.fixture
async def seeded_book():
    store = get_store()
    await store.execute(
        "INSERT INTO books (id, workspace_id, title, created_by) "
        "VALUES (:id, :ws, 'smoke', :uid)",
        {"id": BOOK_ID, "ws": WORKSPACE_ID, "uid": USER_ID},
    )
    return BOOK_ID


@pytest.fixture
async def seeded_chapter(seeded_book):
    store = get_store()
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, is_published, created_by) "
        "VALUES (:ws, :book, 1, 'ch1', 'original content', false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    return seeded_book
