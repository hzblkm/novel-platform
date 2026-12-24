"""P0 comprehensive test suite:
- Continuity 3 conflict types persisted to pending_confirmations without mutating ledger
- Locked entity/rule flag + reducer / resync / reconciler guards -> locked_violation
- Pending accept (bounded patch + locked override) / reject (close only) + 409 optimistic lock
- Workflow rollback: chapter prose + fact_snapshots sync guard + pending batch reject + 409
"""

from __future__ import annotations

import json

import pytest

from app.core.deps import get_job_queue, get_store
from app.modules.ledger.models import (
    CharacterState,
    DeadlineState,
    FactSnapshot,
    OathState,
    TimelineEvent,
)
from app.modules.ledger.reducer import (
    apply_changes_with_guards,
    parse_changes,
    reconcile_deadlines_with_timeline,
    reconcile_oaths_and_tide_countdown,
)
from app.modules.ledger.service import save_snapshot
from app.modules.pipeline.continuity import persist_continuity_hits, scan_continuity
from app.tests.conftest import USER_ID, WORKSPACE_ID
from app.workflows.state_machine import create_workflow


# --- 1. Continuity -> pending_confirmations persistence -----------------------


@pytest.mark.asyncio
async def test_continuity_three_conflicts_persist_pending_without_mutating_ledger(
    client, headers, seeded_book
):
    store = get_store()
    prev_snap = FactSnapshot(
        timeline=[TimelineEvent(chapter_num=1, period="清晨", elapsed="1小时", event="开局")],
        character_states={
            "陈默": CharacterState(
                realm="压制进度 4/5",
                psychological="25岁，已获释",
                key_event="已获释返回家中",
            )
        },
    )
    await save_snapshot(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=seeded_book,
        chapter_num=1,
        snapshot=prev_snap,
        user_id=USER_ID,
    )
    snap_before = await store.fetch_one(
        "SELECT facts, version FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert snap_before is not None

    ch2_body = (
        "上午十点整，陈默站在窗边检查面板。\n\n"
        "上午九点整，陈默确认自己压制进度 2/5，仍然被关在地下室里。"
    )
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 2, '第2章', :content, 'draft', false, 50, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "content": ch2_body, "uid": USER_ID},
    )

    hits = scan_continuity(ch2_body, prev_snap)
    rules = {h.rule for h in hits}
    assert {"timeline_regression", "counter_regression", "state_conflict"}.issubset(rules)

    # Trigger via review/run endpoint
    resp = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/2/review/run",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    list_resp = await client.get(
        f"/api/v1/books/{seeded_book}/pending-confirmations?status=pending",
        headers=headers,
    )
    assert list_resp.status_code == 200, list_resp.text
    items = list_resp.json()
    item_rules = {it["conflict_type"] for it in items}
    assert {"timeline_regression", "counter_regression", "state_conflict"}.issubset(item_rules)
    for it in items:
        assert it["status"] == "pending"
        assert it["excerpt_hit"]
        assert it["ledger_path"]
        assert it["ledger_truth"].get("summary")

    # Ledger truth MUST remain untouched until explicit accept
    snap_after = await store.fetch_one(
        "SELECT facts, version FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert snap_after is not None
    assert snap_after["version"] == snap_before["version"]
    assert snap_after["facts"] == snap_before["facts"]


# --- 2. Locked entity guard in reducer / reconcilers / resync -----------------


def test_reducer_and_reconcilers_skip_locked_entities():
    prev = FactSnapshot(
        character_states={
            "陈默": CharacterState(realm="筑基期", psychological="冷静", key_event="突破"),
            "林风": CharacterState(realm="炼气期", psychological="焦躁"),
        },
        oath_constraints={
            "core_oath": OathState(
                status="active",
                conditions="3月15日早8:00前交押金；灵气潮汐倒计时50:00:00",
            )
        },
        deadline_constraints={
            "D_LOCKED": DeadlineState(
                status="active",
                trigger="核心倒计时",
                due_at="剩余 10 小时",
                overdue=False,
            ),
            "D_OPEN": DeadlineState(
                status="active",
                trigger="普通倒计时",
                due_at="剩余 10 小时",
                overdue=False,
            ),
        },
    )
    changes = parse_changes(
        json.dumps(
            [
                {
                    "kind": "character_state_change",
                    "character_id": "陈默",
                    "realm": "炼气一层",
                    "psychological": "被改写",
                },
                {
                    "kind": "character_state_change",
                    "character_id": "林风",
                    "realm": "筑基初期",
                },
                {
                    "kind": "time_advance",
                    "chapter_num": 2,
                    "period": "3月16日23:00",
                    "elapsed": "2小时",
                    "event": "推进",
                },
            ],
            ensure_ascii=False,
        )
    )
    nxt, violations = apply_changes_with_guards(
        prev,
        changes,
        chapter_num=2,
        locked_keys={"陈默", "core_oath", "D_LOCKED"},
    )
    # Locked entity preserved; unlocked entity updated
    assert nxt.character_states["陈默"].realm == "筑基期"
    assert nxt.character_states["陈默"].psychological == "冷静"
    assert nxt.character_states["林风"].realm == "筑基初期"

    assert len(violations) == 1
    assert violations[0].entity_id == "陈默"
    assert violations[0].dimension == "character_states"

    # Reconcilers must preserve locked oath and deadline
    assert nxt.deadline_constraints["D_LOCKED"].due_at == "剩余 10 小时"
    assert nxt.deadline_constraints["D_OPEN"].due_at == "剩余 8 小时"
    assert "3月15日早8:00" in nxt.oath_constraints["core_oath"].conditions

    data = nxt.model_dump(mode="json")
    reconcile_deadlines_with_timeline(
        data,
        elapsed_hours=5.0,
        explicitly_updated_ids=set(),
        locked_keys={"D_LOCKED"},
    )
    reconcile_oaths_and_tide_countdown(
        data,
        body_text="3月17日 灵气潮汐倒计时 12:00:00",
        locked_keys={"core_oath"},
    )
    assert data["deadline_constraints"]["D_LOCKED"]["due_at"] == "剩余 10 小时"
    assert "50:00:00" in data["oath_constraints"]["core_oath"]["conditions"]


@pytest.mark.asyncio
async def test_entity_lock_api_and_resync_guard(client, headers, seeded_book):
    store = get_store()
    book_row = await store.fetch_one(
        "SELECT version FROM books WHERE id = :id", {"id": seeded_book}
    )
    assert book_row is not None

    # Lock '当前地点' on the book
    lock_resp = await client.patch(
        f"/api/v1/books/{seeded_book}/entities/当前地点",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"locked": True, "label": "核心锚点地点", "dimension": "location_states"},
    )
    assert lock_resp.status_code == 200, lock_resp.text
    assert lock_resp.json()["locked"] is True

    # Stale version must return 409
    stale_resp = await client.patch(
        f"/api/v1/books/{seeded_book}/entities/当前地点",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"locked": False},
    )
    assert stale_resp.status_code == 409

    # Seed chapter 1 snapshot with locked location and chapter 2 prose trying to move it
    prev_snap = FactSnapshot(
        location_states={"当前地点": {"status": "宗门禁地", "trigger_event": "锁定真值"}}
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, CAST(:f AS jsonb), false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "f": prev_snap.model_dump_json(), "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 2, '第2章', '陈默一路奔波来到城南黑市，打探消息。', 'published', true, 20, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    resync_resp = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/2/snapshot/resync",
        headers=headers,
    )
    assert resync_resp.status_code == 200, resync_resp.text
    body = resync_resp.json()
    assert body["locked_violations_count"] == 1
    assert body["facts"]["location_states"]["当前地点"]["status"] == "宗门禁地"

    pending_resp = await client.get(
        f"/api/v1/books/{seeded_book}/pending-confirmations?status=pending",
        headers=headers,
    )
    assert pending_resp.status_code == 200
    items = pending_resp.json()
    assert len(items) == 1
    assert items[0]["conflict_type"] == "locked_violation"
    assert items[0]["locked_entity"] == "当前地点"

    # Accept locked_violation explicitly overrides lock for that proposed change
    accept_resp = await client.post(
        f"/api/v1/books/{seeded_book}/pending-confirmations/{items[0]['id']}/accept",
        headers={**headers, "If-Match": str(items[0]["version"])},
        json={"note": "作者拍板允许迁址"},
    )
    assert accept_resp.status_code == 200, accept_resp.text
    acc_body = accept_resp.json()
    assert acc_body["item"]["status"] == "accepted"
    assert acc_body["ledger_updated"] is True

    ch2_snap = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE book_id = :b AND chapter_num = 2",
        {"b": seeded_book},
    )
    assert ch2_snap is not None
    facts = json.loads(ch2_snap["facts"]) if isinstance(ch2_snap["facts"], str) else ch2_snap["facts"]
    assert facts["location_states"]["当前地点"]["status"] == "城南黑市"


# --- 3. Accept (bounded patch) & Reject (close only) --------------------------


@pytest.mark.asyncio
async def test_pending_accept_patch_and_reject_close_only(client, headers, seeded_book):
    store = get_store()
    prev_snap = FactSnapshot(
        character_states={"陈默": CharacterState(realm="压制进度 4/5", key_event="推进")}
    )
    await save_snapshot(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=seeded_book,
        chapter_num=1,
        snapshot=prev_snap,
        user_id=USER_ID,
    )
    body = "陈默抬头望向面板，压制进度 2/5 让人心头一沉。\n\n上午十点整他出发。上午九点整他又折返。"
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 2, '第2章', :c, 'draft', false, 40, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "c": body, "uid": USER_ID},
    )
    hits = scan_continuity(body, prev_snap)
    await persist_continuity_hits(
        store,
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
        book_id=seeded_book,
        chapter_num=2,
        text=body,
        hits=hits,
    )
    resp = await client.get(
        f"/api/v1/books/{seeded_book}/pending-confirmations?status=pending",
        headers=headers,
    )
    items = resp.json()
    counter_item = next(i for i in items if i["conflict_type"] == "counter_regression")
    timeline_item = next(i for i in items if i["conflict_type"] == "timeline_regression")

    # Accept counter_regression with apply_patch=True
    acc_resp = await client.post(
        f"/api/v1/books/{seeded_book}/pending-confirmations/{counter_item['id']}/accept",
        headers={**headers, "If-Match": str(counter_item["version"])},
        json={"mode": "patch", "apply_patch": True},
    )
    assert acc_resp.status_code == 200, acc_resp.text
    acc = acc_resp.json()
    assert acc["item"]["status"] == "accepted"
    assert acc["patch"] is not None
    assert acc["patch"]["replacement"] != ""
    assert acc["chapter_applied"] is True

    updated_ch = await store.fetch_one(
        "SELECT content FROM chapters WHERE book_id = :b AND num = 2",
        {"b": seeded_book},
    )
    assert updated_ch is not None and "4/5" in updated_ch["content"]

    # Reject timeline_regression closes only; stale If-Match returns 409
    stale = await client.post(
        f"/api/v1/books/{seeded_book}/pending-confirmations/{timeline_item['id']}/reject",
        headers={**headers, "If-Match": "999"},
        json={"note": "stale"},
    )
    assert stale.status_code == 409

    rej_resp = await client.post(
        f"/api/v1/books/{seeded_book}/pending-confirmations/{timeline_item['id']}/reject",
        headers={**headers, "If-Match": str(timeline_item["version"])},
        json={"note": "作者刻意倒叙"},
    )
    assert rej_resp.status_code == 200, rej_resp.text
    assert rej_resp.json()["status"] == "rejected"


# --- 4. Workflow rollback with fact_snapshots guard ---------------------------


@pytest.mark.asyncio
async def test_workflow_rollback_restores_prose_snapshot_and_rejects_pending(
    client, headers, seeded_book
):
    store = get_store()
    queue = get_job_queue()
    orig_content = "第一章原始正文，尚未被新一轮 AI 稿覆盖。"
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 1, '原题', :content, 'published', true, 20, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "content": orig_content, "uid": USER_ID},
    )
    orig_snap = FactSnapshot(
        character_states={"C1": CharacterState(realm="炼气期", key_event="轮前状态")}
    )
    await save_snapshot(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=seeded_book,
        chapter_num=1,
        snapshot=orig_snap,
        user_id=USER_ID,
    )

    wf = await create_workflow(
        store,
        queue,
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
        book_id=seeded_book,
        chapter_num=1,
        kind="write_next_chapter",
        auto_confirm=True,
    )
    wf_id = str(wf["id"])
    await queue.drain()
    wf_after = await store.fetch_one("SELECT * FROM workflows WHERE id = :id", {"id": wf_id})
    assert wf_after is not None and wf_after["status"] == "completed"

    ch_after = await store.fetch_one(
        "SELECT content, version FROM chapters WHERE book_id = :b AND num = 1",
        {"b": seeded_book},
    )
    assert ch_after is not None
    assert ch_after["content"] != orig_content

    snap_after = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert snap_after is not None
    facts_after = (
        json.loads(snap_after["facts"])
        if isinstance(snap_after["facts"], str)
        else snap_after["facts"]
    )
    assert facts_after["character_states"]["C1"]["realm"] == "筑基期"

    # Attach a pending confirmation to this workflow round
    await store.execute(
        "INSERT INTO pending_confirmations ("
        "workspace_id, book_id, chapter_num, source, conflict_type, ledger_path, "
        "excerpt_hit, message, status, workflow_id, created_by"
        ") VALUES (:ws, :book, 1, 'continuity', 'timeline_regression', 'dim:01', "
        "'九点整', '测试待确认项', 'pending', :wf, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "wf": wf_id, "uid": USER_ID},
    )

    # Stale If-Match MUST return 409 without rolling back
    stale_rb = await client.post(
        f"/api/v1/books/{seeded_book}/workflows/{wf_id}/rollback",
        headers={**headers, "If-Match": str(int(ch_after["version"]) + 5)},
    )
    assert stale_rb.status_code == 409

    # Valid rollback
    rb = await client.post(
        f"/api/v1/books/{seeded_book}/workflows/{wf_id}/rollback",
        headers={**headers, "If-Match": str(ch_after["version"])},
    )
    assert rb.status_code == 200, rb.text
    rb_body = rb.json()
    assert rb_body["status"] == "rolled_back"
    assert rb_body["chapter_content"] == orig_content
    assert rb_body["chapter_version"] == int(ch_after["version"]) + 1
    assert rb_body["ledger_rolled_back"] is True
    assert rb_body["rejected_pending_count"] == 1

    # Verify DB state: chapter, snapshot, workflow, pending_confirmations
    ch_restored = await store.fetch_one(
        "SELECT content, title, version FROM chapters WHERE book_id = :b AND num = 1",
        {"b": seeded_book},
    )
    assert ch_restored is not None
    assert ch_restored["content"] == orig_content
    assert ch_restored["title"] == "原题"
    assert int(ch_restored["version"]) == int(ch_after["version"]) + 1

    snap_restored = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert snap_restored is not None
    facts_restored = (
        json.loads(snap_restored["facts"])
        if isinstance(snap_restored["facts"], str)
        else snap_restored["facts"]
    )
    assert facts_restored["character_states"]["C1"]["realm"] == "炼气期"

    wf_restored = await store.fetch_one("SELECT status FROM workflows WHERE id = :id", {"id": wf_id})
    assert wf_restored is not None and wf_restored["status"] == "rolled_back"

    pc_restored = await store.fetch_one(
        "SELECT status FROM pending_confirmations WHERE workflow_id = :wf",
        {"wf": wf_id},
    )
    assert pc_restored is not None and pc_restored["status"] == "rejected"

    # Double rollback must fail with 409
    rb_again = await client.post(
        f"/api/v1/books/{seeded_book}/workflows/{wf_id}/rollback",
        headers={**headers, "If-Match": str(ch_restored["version"])},
    )
    assert rb_again.status_code == 409


@pytest.mark.asyncio
async def test_workflow_rollback_deletes_orphan_snapshot_and_rejects_no_draft(
    client, headers, seeded_book
):
    store = get_store()
    queue = get_job_queue()
    # Seed empty chapter 2 with NO prior fact_snapshots row
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 2, '第2章', '', 'draft', false, 0, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    wf = await create_workflow(
        store,
        queue,
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
        book_id=seeded_book,
        chapter_num=2,
        kind="write_next_chapter",
        auto_confirm=False,
    )
    wf_id = str(wf["id"])
    await queue.drain()
    # Workflow paused at wait_confirm — no draft yet -> 400
    no_draft_rb = await client.post(
        f"/api/v1/books/{seeded_book}/workflows/{wf_id}/rollback",
        headers={**headers, "If-Match": "1"},
    )
    assert no_draft_rb.status_code == 400

    # Confirm and finish writing chapter 2
    wf_wait = await store.fetch_one("SELECT version FROM workflows WHERE id = :id", {"id": wf_id})
    assert wf_wait is not None
    conf = await client.post(
        f"/api/v1/workflows/{wf_id}/confirm",
        headers={**headers, "If-Match": str(wf_wait["version"])},
        json={"decision": "approve", "note": "继续"},
    )
    assert conf.status_code == 200
    await queue.drain()

    ch2 = await store.fetch_one(
        "SELECT version, content FROM chapters WHERE book_id = :b AND num = 2",
        {"b": seeded_book},
    )
    assert ch2 is not None and ch2["content"]
    snap_created = await store.fetch_one(
        "SELECT id FROM fact_snapshots WHERE book_id = :b AND chapter_num = 2",
        {"b": seeded_book},
    )
    assert snap_created is not None

    rb = await client.post(
        f"/api/v1/books/{seeded_book}/workflows/{wf_id}/rollback",
        headers={**headers, "If-Match": str(ch2["version"])},
    )
    assert rb.status_code == 200, rb.text
    assert rb.json()["ledger_rolled_back"] is True
    assert rb.json()["chapter_content"] == ""

    # Orphan snapshot created only by this rolled-back round must be removed
    snap_gone = await store.fetch_one(
        "SELECT id FROM fact_snapshots WHERE book_id = :b AND chapter_num = 2",
        {"b": seeded_book},
    )
    assert snap_gone is None


@pytest.mark.asyncio
async def test_ledger_commit_respects_locked_entity(client, headers, seeded_book):
    store = get_store()
    queue = get_job_queue()
    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None

    # MockChapterLLM updates character_id='C1' -> realm='筑基期'. Lock C1 first.
    lock_resp = await client.patch(
        f"/api/v1/books/{seeded_book}/entities/C1",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"locked": True, "label": "主角边界", "dimension": "character_states"},
    )
    assert lock_resp.status_code == 200

    prev_snap = FactSnapshot(
        character_states={"C1": CharacterState(realm="凡人（锁定）", key_event="不可覆写")}
    )
    await save_snapshot(
        store,
        workspace_id=WORKSPACE_ID,
        book_id=seeded_book,
        chapter_num=1,
        snapshot=prev_snap,
        user_id=USER_ID,
    )
    wf = await create_workflow(
        store,
        queue,
        workspace_id=WORKSPACE_ID,
        user_id=USER_ID,
        book_id=seeded_book,
        chapter_num=2,
        kind="write_next_chapter",
        auto_confirm=True,
    )
    await queue.drain()

    ch2_snap = await store.fetch_one(
        "SELECT facts FROM fact_snapshots WHERE book_id = :b AND chapter_num = 2",
        {"b": seeded_book},
    )
    assert ch2_snap is not None
    facts = json.loads(ch2_snap["facts"]) if isinstance(ch2_snap["facts"], str) else ch2_snap["facts"]
    assert facts["character_states"]["C1"]["realm"] == "凡人（锁定）"

    pending_resp = await client.get(
        f"/api/v1/books/{seeded_book}/pending-confirmations?status=pending",
        headers=headers,
    )
    items = pending_resp.json()
    assert any(
        it["conflict_type"] == "locked_violation"
        and it["locked_entity"] == "C1"
        and str(it["workflow_id"]) == str(wf["id"])
        for it in items
    )
