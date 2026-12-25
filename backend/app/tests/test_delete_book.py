"""Tests for DELETE /api/v1/books/{book_id} hard delete with planning_kit preservation."""

from __future__ import annotations

import json
import uuid

import pytest

from app.core.deps import get_store
from app.tests.conftest import USER_ID, WORKSPACE_ID


@pytest.mark.asyncio
async def test_delete_book_cascades_preserves_planning_kit_and_cleans_world_bible(
    client, headers
):
    store = get_store()

    # Create two books via API so workspaces.settings.world_bibles holds both keys.
    res_a = await client.post(
        "/api/v1/books",
        headers=headers,
        json={"title": "待删测试书", "description": "将被永久删除"},
    )
    assert res_a.status_code == 201, res_a.text
    book_a = res_a.json()["id"]

    res_b = await client.post(
        "/api/v1/books",
        headers=headers,
        json={"title": "保留测试书", "description": "不能被误删"},
    )
    assert res_b.status_code == 201, res_b.text
    book_b = res_b.json()["id"]

    # Seed dependent rows for book_a across every cascaded table + planning_kits.
    kit_row = await store.fetch_one(
        "INSERT INTO planning_kits (workspace_id, book_id, created_by, source_mode, status, blueprint_data) "
        "VALUES (:ws, :book, :uid, 'spark_card', 'instantiated', CAST('{\"title\":\"保留蓝图\"}' AS jsonb)) "
        "RETURNING id",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )
    assert kit_row is not None
    kit_id = str(kit_row["id"])

    await store.execute(
        "INSERT INTO book_volumes (workspace_id, book_id, volume_num, title, created_by) "
        "VALUES (:ws, :book, 1, '第一卷', :uid)",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, created_by) "
        "VALUES (:ws, :book, 'F1', '伏笔一', :uid)",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO lore_chunks (workspace_id, book_id, chapter_num, content, content_segmented, created_by) "
        "VALUES (:ws, :book, 1, '测试文本', '测试 文本', :uid)",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO workflows (workspace_id, book_id, chapter_num, status, current_step, created_by) "
        "VALUES (:ws, :book, 1, 'completed', 'completed', :uid)",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO pending_confirmations (workspace_id, book_id, chapter_num, conflict_type, created_by) "
        "VALUES (:ws, :book, 1, 'timeline_regression', :uid)",
        {"ws": WORKSPACE_ID, "book": book_a, "uid": USER_ID},
    )

    del_resp = await client.delete(f"/api/v1/books/{book_a}", headers=headers)
    assert del_resp.status_code == 200, del_resp.text
    body = del_resp.json()
    assert body["deleted"] is True
    assert body["book_id"] == book_a
    assert body["unlinked_planning_kits"] == 1
    assert body["world_bible_removed"] is True

    # book_a and all cascaded child tables must be gone.
    for table in (
        "books",
        "chapters",
        "fact_snapshots",
        "open_loops",
        "lore_chunks",
        "workflows",
        "book_volumes",
        "pending_confirmations",
    ):
        col = "id" if table == "books" else "book_id"
        row = await store.fetch_one(
            f"SELECT COUNT(*) AS cnt FROM {table} WHERE {col} = :book",
            {"book": book_a},
        )
        assert row is not None and int(row["cnt"]) == 0, f"{table} still has rows for deleted book"

    # planning_kits row MUST survive with book_id = NULL.
    kit_after = await store.fetch_one(
        "SELECT id, book_id, blueprint_data FROM planning_kits WHERE id = :id",
        {"id": kit_id},
    )
    assert kit_after is not None
    assert kit_after["book_id"] is None

    # workspaces.settings.world_bibles must drop book_a and keep book_b.
    ws_row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": WORKSPACE_ID},
    )
    assert ws_row is not None
    ws_settings = (
        json.loads(ws_row["settings"])
        if isinstance(ws_row["settings"], str)
        else ws_row["settings"]
    )
    bibles = ws_settings.get("world_bibles") or {}
    assert book_a not in bibles
    assert book_b in bibles

    # Deleting again returns 404.
    again = await client.delete(f"/api/v1/books/{book_a}", headers=headers)
    assert again.status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("active_status", ["pending", "running", "waiting_confirm"])
async def test_delete_book_rejects_active_workflow_with_409(
    client, headers, seeded_book, active_status
):
    store = get_store()
    await store.execute(
        "INSERT INTO workflows (workspace_id, book_id, chapter_num, status, current_step, created_by) "
        "VALUES (:ws, :book, 1, :status, 'chapter_draft', :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "status": active_status, "uid": USER_ID},
    )

    resp = await client.delete(f"/api/v1/books/{seeded_book}", headers=headers)
    assert resp.status_code == 409, resp.text

    still_exists = await store.fetch_one(
        "SELECT id FROM books WHERE id = :id", {"id": seeded_book}
    )
    assert still_exists is not None


@pytest.mark.asyncio
async def test_delete_book_cross_workspace_returns_404(client, seeded_book):
    other_ws = str(uuid.uuid4())
    other_user = str(uuid.uuid4())
    store = get_store()
    await store.execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'other', :slug, :uid, :uid)",
        {"id": other_ws, "slug": f"other-{other_ws}", "uid": other_user},
    )
    resp = await client.delete(
        f"/api/v1/books/{seeded_book}",
        headers={"X-Workspace-ID": other_ws, "X-User-ID": other_user},
    )
    assert resp.status_code == 404

    still_exists = await store.fetch_one(
        "SELECT id FROM books WHERE id = :id", {"id": seeded_book}
    )
    assert still_exists is not None
