import pytest

from app.core.deps import get_store
from app.modules.rag.service import upsert_chunk
from app.workflows.state_machine import checkpoint, load_workflow, suspend
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID


@pytest.mark.asyncio
async def test_database_connection():
    row = await get_store().fetch_one("SELECT 1 AS ok")
    assert row == {"ok": 1}


@pytest.mark.asyncio
async def test_core_tables_read_write(seeded_book):
    store = get_store()
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, created_by) "
        "VALUES (:ws, :book, 1, CAST(:facts AS jsonb), :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "facts": '[{"name":"hero"}]', "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, created_by) "
        "VALUES (:ws, :book, 'L1', 'find the key', :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    chunk = await upsert_chunk(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book, user_id=USER_ID,
        content="主角在雨夜寻找那把丢失的钥匙。", chapter_num=1,
    )
    assert chunk["content_segmented"]

    assert (await store.fetch_one("SELECT is_dirty FROM fact_snapshots LIMIT 1"))["is_dirty"] is False
    assert (await store.fetch_one("SELECT status FROM open_loops LIMIT 1"))["status"] == "open"
    assert (await store.fetch_one("SELECT tsv IS NOT NULL AS has_tsv FROM lore_chunks LIMIT 1"))["has_tsv"]
    assert await store.fetch_one("SELECT COUNT(*) AS n FROM books") == {"n": 1}


@pytest.mark.asyncio
async def test_optimistic_lock_conflict_409(client, headers, seeded_chapter):
    first = await client.patch(
        f"/api/v1/books/{BOOK_ID}/chapters/1",
        json={"content": "revised content"},
        headers={**headers, "If-Match": "1"},
    )
    assert first.status_code == 200, first.text
    assert first.json()["version"] == 2

    conflict = await client.patch(
        f"/api/v1/books/{BOOK_ID}/chapters/1",
        json={"content": "stale content"},
        headers={**headers, "If-Match": "1"},
    )
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["error"]["code"] == "version_conflict"


@pytest.mark.asyncio
async def test_published_rewrite_marks_downstream_dirty(client, headers, seeded_book):
    store = get_store()
    for num in (1, 2):
        await store.execute(
            "INSERT INTO chapters (workspace_id, book_id, num, content, is_published, created_by) "
            "VALUES (:ws, :book, :num, 'original', :published, :uid)",
            {"ws": WORKSPACE_ID, "book": seeded_book, "num": num, "published": num == 1, "uid": USER_ID},
        )
        await store.execute(
            "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, created_by) "
            "VALUES (:ws, :book, :num, '[]'::jsonb, :uid)",
            {"ws": WORKSPACE_ID, "book": seeded_book, "num": num, "uid": USER_ID},
        )

    response = await client.patch(
        f"/api/v1/books/{BOOK_ID}/chapters/1",
        json={"content": "rewritten", "is_published": True},
        headers={**headers, "If-Match": "1"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["downstream_marked_dirty"] is True

    first = await store.fetch_one(
        "SELECT is_dirty FROM fact_snapshots WHERE chapter_num = 1"
    )
    later = await store.fetch_one(
        "SELECT is_dirty FROM fact_snapshots WHERE chapter_num = 2"
    )
    assert first["is_dirty"] is False
    assert later["is_dirty"] is True


@pytest.mark.asyncio
async def test_workflow_suspend_and_resume(client, headers, seeded_chapter, queue):
    started = await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters/1/workflow/start",
        headers=headers,
    )
    assert started.status_code == 202, started.text
    workflow_id = started.json()["workflow_id"]

    store = get_store()
    await queue.drain()
    workflow = await load_workflow(store, workflow_id, WORKSPACE_ID)
    assert workflow["status"] == "waiting_confirm"
    assert workflow["current_step"] == "wait_confirm"

    suspended = await suspend(
        store, workflow_id, WORKSPACE_ID, workflow["version"],
        {**dict(workflow["step_artifacts"]), "draft": "第一章草稿", "gate_warning": "none"},
    )
    assert suspended["status"] == "waiting_confirm"

    # Simulate a service restart: rebuild the checkpoint purely from the DB row.
    reloaded = await load_workflow(store, workflow_id, WORKSPACE_ID)
    restored = checkpoint(reloaded)
    assert restored["current_step"] == "wait_confirm"
    assert restored["step_artifacts"]["draft"] == "第一章草稿"

    confirmed = await client.post(
        f"/api/v1/workflows/{workflow_id}/confirm",
        json={"decision": "approve", "note": "looks good"},
        headers={**headers, "If-Match": str(restored["version"])},
    )
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["status"] == "running"
    assert body["current_step"] == "chapter_draft"
    assert body["step_artifacts"]["confirmed"] is True
    await queue.drain()

    stream = await client.get(
        f"/api/v1/workflows/{workflow_id}/stream?max_wait=1",
        headers=headers,
    )
    assert stream.status_code == 200
    allowed = {
        "step_change", "outline_delta", "wait_confirm", "draft_delta",
        "gate_warning", "deslop_diff", "completed", "error",
    }
    events = [line[7:] for line in stream.text.splitlines() if line.startswith("event: ")]
    assert events and set(events) <= allowed

    bad = await client.patch(
        f"/api/v1/books/{BOOK_ID}/chapters/1",
        json={"content": "x"},
        headers={**headers, "If-Match": "999"},
    )
    assert bad.status_code == 409
