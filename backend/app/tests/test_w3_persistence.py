"""W3 full-stack persistence tests: Books/WorldBible/Chapters CRUD, 409 optimistic lock,
historical chapter rewrite dirtying, Lore ingestion (jieba + 1024d), and BYOK AES-256-GCM.
"""

import pytest

from app.core.deps import get_store
from app.core.security import decrypt_secret
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.service import save_snapshot
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID


@pytest.mark.asyncio
async def test_w3_books_chapters_world_bible_and_409_lock(client, headers, seeded_book):
    # 1. Create a new book with world bible hard constraints
    create_res = await client.post(
        "/api/v1/books",
        headers=headers,
        json={
            "title": "剑来测试卷",
            "genre": "东方玄幻",
            "description": "少年执剑走天下",
            "target_words": 800000,
            "default_style_preset": "fierce_action",
            "hard_constraints": [
                {
                    "id": "hc_1",
                    "category": "力量体系",
                    "title": "境界不可跨两阶斩杀",
                    "rule": "严禁炼气期越级秒杀金丹期",
                    "strictness": "hard",
                }
            ],
        },
    )
    assert create_res.status_code == 201, create_res.text
    book = create_res.json()
    book_id = book["id"]
    assert book["title"] == "剑来测试卷"
    assert len(book["world_bible"]["hardConstraints"]) == 1

    # 2. List books includes created book (F5 reload persistence)
    list_res = await client.get("/api/v1/books", headers=headers)
    assert list_res.status_code == 200
    assert any(b["id"] == book_id for b in list_res.json())

    # 3. Update world bible with wrong If-Match -> 409, right If-Match -> 200
    bad_wb = await client.patch(
        f"/api/v1/books/{book_id}/world-bible",
        headers={**headers, "If-Match": "999"},
        json={"synopsis": "冲突版本"},
    )
    assert bad_wb.status_code == 409

    ok_wb = await client.patch(
        f"/api/v1/books/{book_id}/world-bible",
        headers={**headers, "If-Match": str(book["version"])},
        json={"synopsis": "修订后的简介"},
    )
    assert ok_wb.status_code == 200
    assert ok_wb.json()["world_bible"]["synopsis"] == "修订后的简介"
    assert ok_wb.json()["version"] == book["version"] + 1

    # 4. List chapters (seeded chapter 1) and create chapter 2
    chs_res = await client.get(f"/api/v1/books/{book_id}/chapters", headers=headers)
    assert chs_res.status_code == 200
    assert len(chs_res.json()) == 1
    assert chs_res.json()[0]["num"] == 1

    ch2_res = await client.post(
        f"/api/v1/books/{book_id}/chapters",
        headers=headers,
        json={
            "title": "风起黑风峡",
            "content": "夜风卷过峡谷，无舌青铜铃轻颤。",
            "status": "published",
            "is_published": True,
        },
    )
    assert ch2_res.status_code == 201
    ch2 = ch2_res.json()
    assert ch2["num"] == 2
    assert ch2["word_count"] > 0

    # 5. GET single chapter + 409 conflict check on PATCH
    get_ch2 = await client.get(f"/api/v1/books/{book_id}/chapters/2", headers=headers)
    assert get_ch2.status_code == 200
    assert "无舌青铜铃" in get_ch2.json()["content"]

    conflict_patch = await client.patch(
        f"/api/v1/books/{book_id}/chapters/2",
        headers={**headers, "If-Match": "999"},
        json={"content": "过期版本覆盖"},
    )
    assert conflict_patch.status_code == 409


@pytest.mark.asyncio
async def test_w3_historical_rewrite_marks_downstream_dirty_and_reconciles(
    client, headers, seeded_book, queue
):
    # Create published chapter 1 and chapter 2 + snapshot for chapter 2
    ch1 = (
        await client.post(
            f"/api/v1/books/{BOOK_ID}/chapters",
            headers=headers,
            json={
                "num": 1,
                "title": "初入山门",
                "content": "第一章旧正文：林玄在山门前领到铁剑。",
                "status": "published",
                "is_published": True,
            },
        )
    ).json()
    await client.post(
        f"/api/v1/books/{BOOK_ID}/chapters",
        headers=headers,
        json={
            "num": 2,
            "title": "暗夜试剑",
            "content": "第二章正文：林玄拔剑试锋。",
            "status": "published",
            "is_published": True,
        },
    )
    await save_snapshot(
        get_store(),
        workspace_id=WORKSPACE_ID,
        book_id=BOOK_ID,
        chapter_num=2,
        snapshot=FactSnapshot(),
        user_id=USER_ID,
    )

    # Rewrite published chapter 1 -> chapter 2 snapshot becomes is_dirty=true & chapter 1 lore_chunks recomputed
    rewrite_res = await client.patch(
        f"/api/v1/books/{BOOK_ID}/chapters/1",
        headers={**headers, "If-Match": str(ch1["version"])},
        json={"content": "第一章改写后正文：林玄改领青铜古剑并记下黑风峡暗语。"},
    )
    assert rewrite_res.status_code == 200
    assert rewrite_res.json()["downstream_marked_dirty"] is True
    assert rewrite_res.json()["downstream_dirty_count"] == 1

    await queue.drain()

    snaps = (await client.get(f"/api/v1/books/{BOOK_ID}/snapshots", headers=headers)).json()
    snap2 = next(s for s in snaps if s["chapter_num"] == 2)
    assert snap2["is_dirty"] is True

    # Verify recompute_lore_chunks ran and populated jieba segmented text
    chunks = await get_store().fetch_all(
        "SELECT content_segmented FROM lore_chunks WHERE book_id = :book AND chapter_num = 1",
        {"book": BOOK_ID},
    )
    assert len(chunks) >= 1
    assert "黑风峡" in chunks[0]["content_segmented"] or "青铜" in chunks[0]["content_segmented"]

    # Reconcile snapshot -> clears is_dirty=false
    reconcile_res = await client.patch(
        f"/api/v1/books/{BOOK_ID}/snapshots/2",
        headers={**headers, "If-Match": str(snap2["version"])},
        json={"is_dirty": False},
    )
    assert reconcile_res.status_code == 200
    snaps_after = (await client.get(f"/api/v1/books/{BOOK_ID}/snapshots", headers=headers)).json()
    snap2_after = next(s for s in snaps_after if s["chapter_num"] == 2)
    assert snap2_after["is_dirty"] is False


@pytest.mark.asyncio
async def test_w3_open_loops_lore_ingestion_and_byok_encryption(client, headers, seeded_book):
    # 1. Open loops list + PATCH status resolved -> stale version 409 check
    loop_row = await get_store().fetch_one(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, description, status, opened_chapter, created_by) "
        "VALUES (:ws, :book, 'LOOP-TEST', '青铜铃', '第12章所得无舌青铜铃', 'open', 12, :uid) RETURNING id, version",
        {"ws": WORKSPACE_ID, "book": BOOK_ID, "uid": USER_ID},
    )
    loops = (await client.get(f"/api/v1/books/{BOOK_ID}/open-loops", headers=headers)).json()
    assert any(l["code"] == "LOOP-TEST" for l in loops)

    resolve_res = await client.patch(
        f"/api/v1/open-loops/{loop_row['id']}",
        headers={**headers, "If-Match": str(loop_row["version"])},
        json={"status": "resolved", "closed_chapter": 42},
    )
    assert resolve_res.status_code == 200
    assert resolve_res.json()["version"] == loop_row["version"] + 1

    # Stale version triggers 409
    stale_res = await client.patch(
        f"/api/v1/open-loops/{loop_row['id']}",
        headers={**headers, "If-Match": str(loop_row["version"])},
        json={"status": "abandoned"},
    )
    assert stale_res.status_code == 409

    # 2. Lore document ingestion (500/50 chunking + jieba + 1024d embedding) & delete
    long_lore = "黑风峡位于青云宗西北三百里，峡内常年大雾弥漫，暗哨密布。" * 35
    lore_res = await client.post(
        f"/api/v1/books/{BOOK_ID}/lore",
        headers=headers,
        json={"filename": "heifengxia.md", "content": long_lore},
    )
    assert lore_res.status_code == 201, lore_res.text
    doc = lore_res.json()
    assert doc["chunk_count"] >= 2
    assert doc["status"] == "indexed"

    lore_list = (await client.get(f"/api/v1/books/{BOOK_ID}/lore", headers=headers)).json()
    assert any(d["id"] == doc["id"] and d["chunk_count"] == doc["chunk_count"] for d in lore_list)

    del_res = await client.delete(f"/api/v1/books/{BOOK_ID}/lore/{doc['id']}", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["deleted_chunks"] == doc["chunk_count"]

    # 3. BYOK AES-256-GCM encryption & masked-only response
    secret_key = "sk-live-super-secret-value-9876"
    save_byok = await client.put(
        "/api/v1/settings/byok",
        headers=headers,
        json={
            "provider": "openai",
            "model": "openai/deepseek-v4.1-flash",
            "base_url": "https://api.kkaiapi.com/v1",
            "api_key": secret_key,
        },
    )
    assert save_byok.status_code == 200
    byok_json = save_byok.json()
    assert byok_json["has_key"] is True
    assert byok_json["masked_key"] == "sk-****9876"
    assert secret_key not in save_byok.text

    # Reload BYOK settings: still never leaks plaintext
    get_byok = await client.get("/api/v1/settings/byok", headers=headers)
    assert get_byok.status_code == 200
    assert get_byok.json()["has_key"] is True
    assert get_byok.json()["masked_key"] == "sk-****9876"
    assert secret_key not in get_byok.text

    # Verify DB stores real AES-256-GCM ciphertext that decrypts to secret_key
    db_key = await get_store().fetch_one(
        "SELECT encrypted_key, nonce FROM user_api_keys "
        "WHERE workspace_id = :ws AND user_id = :uid AND is_active = true LIMIT 1",
        {"ws": WORKSPACE_ID, "uid": USER_ID},
    )
    assert db_key is not None
    assert decrypt_secret(bytes(db_key["encrypted_key"]), bytes(db_key["nonce"])) == secret_key

    # Clear BYOK key
    clear_res = await client.delete("/api/v1/settings/byok/key", headers=headers)
    assert clear_res.status_code == 200
    assert clear_res.json()["has_key"] is False
    assert clear_res.json()["masked_key"] is None
