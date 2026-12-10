import os
import uuid

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+asyncpg://novel:novel_dev_pass@localhost:5432/novel_db",
)
os.environ.setdefault("LLM_MOCK_MODE", "true")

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


@pytest.fixture(autouse=True)
async def reset_database():
    store = get_store()
    await store.execute("TRUNCATE TABLE " + ", ".join(TABLES) + " CASCADE")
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
