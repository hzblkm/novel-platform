"""P1-6 volume/entity/loop archive & pin tests (RAG denoising, locked exemption, zero regression)."""

from __future__ import annotations

import pytest

from app.core.deps import get_job_queue, get_store
from app.modules.ledger.archive import (
    ArchiveState,
    filter_snapshot_for_context,
    load_archive_state,
    load_loops_for_context,
)
from app.modules.ledger.models import (
    CharacterState,
    FactSnapshot,
    Foreshadow,
    HardConstraint,
    TimelineEvent,
)
from app.modules.ledger.service import save_snapshot
from app.modules.pipeline.dag import PipelineContext, rag_retrieve_node
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document, search
from app.tests.conftest import USER_ID, WORKSPACE_ID


@pytest.mark.asyncio
async def test_volume_archive_toggle_and_optimistic_lock(client, headers, seeded_book):
    store = get_store()
    vol = await store.fetch_one(
        "INSERT INTO book_volumes (workspace_id, book_id, volume_num, title, chapter_start, chapter_end, status, created_by) "
        "VALUES (:ws, :book, 1, '第一卷', 1, 10, 'completed', :uid) RETURNING id, version",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    assert vol is not None
    vid = str(vol["id"])
    ver = int(vol["version"])

    # Archive volume
    r1 = await client.patch(
        f"/api/v1/books/{seeded_book}/volumes/{vid}",
        headers={**headers, "If-Match": str(ver)},
        json={"archived": True},
    )
    assert r1.status_code == 200, r1.text
    assert r1.json()["archived"] is True
    assert r1.json()["archived_at"] is not None
    assert r1.json()["version"] == ver + 1

    # Stale If-Match must return 409
    stale = await client.patch(
        f"/api/v1/books/{seeded_book}/volumes/{vid}",
        headers={**headers, "If-Match": str(ver)},
        json={"archived": False},
    )
    assert stale.status_code == 409

    # Unarchive volume
    r2 = await client.patch(
        f"/api/v1/books/{seeded_book}/volumes/{vid}",
        headers={**headers, "If-Match": str(ver + 1)},
        json={"archived": False},
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["archived"] is False
    assert r2.json()["archived_at"] is None


@pytest.mark.asyncio
async def test_rag_default_filters_archived_volume_and_penetrates_when_requested(
    client, headers, seeded_book
):
    store = get_store()
    embedder = build_embedding(force_mock=True)

    vol1 = await store.fetch_one(
        "INSERT INTO book_volumes (workspace_id, book_id, volume_num, title, chapter_start, chapter_end, status, created_by) "
        "VALUES (:ws, :book, 1, '旧卷一', 1, 5, 'completed', :uid) RETURNING id, version",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    assert vol1 is not None

    # Index: ch=0 uploaded lore_doc (always kept), ch=2 archived volume, ch=7 active volume
    await index_document(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=seeded_book, user_id=USER_ID,
        text="青铜钥匙设定资料总览。", chapter_num=0, metadata={"source": "lore_doc"},
    )
    await index_document(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=seeded_book, user_id=USER_ID,
        text="旧卷第二章中主角藏起了青铜钥匙。", chapter_num=2,
    )
    await index_document(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=seeded_book, user_id=USER_ID,
        text="新卷第七章里青铜钥匙再次震动。", chapter_num=7,
    )

    # Archive volume 1 (ch 1..5)
    resp = await client.patch(
        f"/api/v1/books/{seeded_book}/volumes/{vol1['id']}",
        headers={**headers, "If-Match": str(vol1["version"])},
        json={"archived": True},
    )
    assert resp.status_code == 200

    arch = await load_archive_state(store, workspace_id=WORKSPACE_ID, book_id=seeded_book)
    assert arch.archived_chapter_ranges == [(1, 5)]

    # Default RAG search excludes archived ch=2 while keeping ch=0 lore_doc & ch=7 active
    hits_default = await search(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=seeded_book,
        query="青铜钥匙", max_chapter_num=8,
        include_archived=False, exclude_chapter_ranges=arch.archived_chapter_ranges,
    )
    default_chs = {h.chapter_num for h in hits_default}
    assert 2 not in default_chs
    assert 7 in default_chs
    assert 0 in default_chs

    # include_archived=True penetrates archived volume cleanly
    hits_all = await search(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=seeded_book,
        query="青铜钥匙", max_chapter_num=8,
        include_archived=True, exclude_chapter_ranges=arch.archived_chapter_ranges,
    )
    all_chs = {h.chapter_num for h in hits_all}
    assert 2 in all_chs and 7 in all_chs and 0 in all_chs


@pytest.mark.asyncio
async def test_locked_core_card_exempt_and_pin_recall_and_zero_regression(
    client, headers, seeded_book
):
    store = get_store()
    queue = get_job_queue()

    # Zero regression when nothing is archived
    snap = FactSnapshot(
        character_states={
            "主角": CharacterState(realm="金丹期", key_event="核心"),
            "退场配角": CharacterState(realm="筑基期", key_event="旧卷退场"),
        },
        foreshadowing={
            "F_CLOSED": Foreshadow(status="resolved", payoff_chapter=2, note="旧卷已回收"),
            "F_OPEN": Foreshadow(status="open", setup_chapter=2, note="仍未回收"),
        },
        world_hard_constraints=[HardConstraint(rule="金手指不可逆", scope="global", locked=True)],
        timeline=[
            TimelineEvent(chapter_num=2, period="旧卷", event="旧事"),
            TimelineEvent(chapter_num=8, period="新卷", event="新事"),
        ],
    )
    plain_state = ArchiveState()
    assert filter_snapshot_for_context(snap, archive_state=plain_state) == snap

    # Lock '主角' and try archiving it -> MUST return 409
    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None
    lock_r = await client.patch(
        f"/api/v1/books/{seeded_book}/entities/主角",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"locked": True, "dimension": "character_states"},
    )
    assert lock_r.status_code == 200
    book_ver = lock_r.json()["version"]

    blocked = await client.patch(
        f"/api/v1/books/{seeded_book}/archive/entities/主角",
        headers={**headers, "If-Match": str(book_ver)},
        json={"archived": True},
    )
    assert blocked.status_code == 409

    # Archive '退场配角' + archive volume 1 (ch 1..5)
    arch_ent = await client.patch(
        f"/api/v1/books/{seeded_book}/archive/entities/退场配角",
        headers={**headers, "If-Match": str(book_ver)},
        json={"archived": True},
    )
    assert arch_ent.status_code == 200
    book_ver = arch_ent.json()["version"]

    vol1 = await store.fetch_one(
        "INSERT INTO book_volumes (workspace_id, book_id, volume_num, title, chapter_start, chapter_end, status, created_by) "
        "VALUES (:ws, :book, 1, '旧卷一', 1, 5, 'completed', :uid) RETURNING id, version",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    assert vol1 is not None
    await client.patch(
        f"/api/v1/books/{seeded_book}/volumes/{vol1['id']}",
        headers={**headers, "If-Match": str(vol1["version"])},
        json={"archived": True},
    )

    arch_state = await load_archive_state(store, workspace_id=WORKSPACE_ID, book_id=seeded_book)
    filtered = filter_snapshot_for_context(snap, archive_state=arch_state)
    assert "主角" in filtered.character_states
    assert "退场配角" not in filtered.character_states
    assert "F_CLOSED" not in filtered.foreshadowing
    assert "F_OPEN" in filtered.foreshadowing
    assert len(filtered.world_hard_constraints) == 1
    assert [t.chapter_num for t in filtered.timeline] == [8]

    # Pin '退场配角' back -> MUST reappear in context
    pin_r = await client.patch(
        f"/api/v1/books/{seeded_book}/archive/entities/退场配角",
        headers={**headers, "If-Match": str(book_ver)},
        json={"pinned": True},
    )
    assert pin_r.status_code == 200
    arch_state_pinned = await load_archive_state(store, workspace_id=WORKSPACE_ID, book_id=seeded_book)
    filtered_pinned = filter_snapshot_for_context(snap, archive_state=arch_state_pinned)
    assert "退场配角" in filtered_pinned.character_states

    # Verify loop archive & pin recall
    loop_row = await store.fetch_one(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, status, opened_chapter, archived, created_by) "
        "VALUES (:ws, :book, 'F99', '归档伏笔', 'open', 1, true, :uid) RETURNING id, version",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    assert loop_row is not None
    loops_hidden = await load_loops_for_context(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book, archive_state=arch_state_pinned
    )
    assert not any(l["code"] == "F99" for l in loops_hidden)

    pin_loop = await client.patch(
        f"/api/v1/books/{seeded_book}/archive/loops/{loop_row['id']}",
        headers={**headers, "If-Match": str(loop_row["version"])},
        json={"pinned": True},
    )
    assert pin_loop.status_code == 200
    loops_recalled = await load_loops_for_context(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book, archive_state=arch_state_pinned
    )
    assert any(l["code"] == "F99" for l in loops_recalled)

    # End-to-end check inside rag_retrieve_node (archived loop excluded, DB snapshot untouched)
    await save_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=seeded_book,
        chapter_num=8, snapshot=snap, user_id=USER_ID,
    )
    ctx = PipelineContext(
        store=store, queue=queue,
        workflow={"id": "wf-arch", "workspace_id": WORKSPACE_ID, "created_by": USER_ID, "book_id": seeded_book, "chapter_num": 9},
        artifacts={"style_preset": "爽点优先"},
    )
    await rag_retrieve_node(ctx)
    assert "金手指不可逆" in ctx.artifacts["context_prompt"]
    assert "主角" in ctx.artifacts["context_prompt"]
    assert "旧卷已回收" not in ctx.artifacts["context_prompt"]
