"""Tests for Story Bible dual-layer API endpoints."""

from __future__ import annotations

import json
import uuid

from app.core.deps import get_store
from app.tests.conftest import USER_ID, WORKSPACE_ID

OTHER_WORKSPACE_ID = str(uuid.UUID(int=99))


async def test_get_story_bible_empty_and_populated(client, headers, seeded_book):
    # Empty snapshot fallback
    res = await client.get(f"/api/v1/books/{seeded_book}/story-bible", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["book_id"] == seeded_book
    assert data["book_version"] == 1
    assert data["latest_snapshot"]["chapter_num"] == 1
    assert data["latest_snapshot"]["version"] == 1
    assert data["latest_snapshot"]["facts"]["character_states"] == {}
    assert data["static_profiles"] == {"characters": {}, "factions": {}}
    assert data["open_loops"] == []
    assert data["locked_entities"] == {}
    assert data["archived_entities"] == []
    assert data["pinned_entities"] == []

    # Seed snapshot + loop + profiles
    store = get_store()
    facts = {
        "character_states": {
            "林渊": {
                "realm": "筑基后期",
                "abilities": ["惊鸿剑诀"],
                "psychological": "戒备",
                "relations": {"苏婉": 65, "赵无咎": -80},
                "key_event": "青云宗试炼夺魁",
            }
        },
        "faction_states": {
            "青云宗": {"status": "暗潮涌动", "trigger_event": "内门大比"}
        },
    }
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, version, created_by) "
        "VALUES (:ws, :book, 5, CAST(:facts AS jsonb), false, 3, :uid)",
        {
            "ws": WORKSPACE_ID,
            "book": seeded_book,
            "facts": json.dumps(facts, ensure_ascii=False),
            "uid": USER_ID,
        },
    )
    await store.execute(
        "INSERT INTO open_loops (workspace_id, book_id, code, title, description, status, opened_chapter, created_by) "
        "VALUES (:ws, :book, 'LOOP-001', '青铜铃来历', '无舌青铜铃为何镇魂', 'open', 2, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    res2 = await client.get(f"/api/v1/books/{seeded_book}/story-bible", headers=headers)
    assert res2.status_code == 200
    body = res2.json()
    assert body["latest_snapshot"]["chapter_num"] == 5
    assert body["latest_snapshot"]["version"] == 3
    assert body["latest_snapshot"]["facts"]["character_states"]["林渊"]["realm"] == "筑基后期"
    assert body["latest_snapshot"]["facts"]["character_states"]["林渊"]["relations"]["苏婉"] == 65
    assert body["latest_snapshot"]["facts"]["faction_states"]["青云宗"]["status"] == "暗潮涌动"
    assert len(body["open_loops"]) == 1
    assert body["open_loops"][0]["code"] == "LOOP-001"
    assert body["open_loops"][0]["archived"] is False
    assert body["open_loops"][0]["pinned"] is False


async def test_put_story_bible_profiles_and_optimistic_lock(client, headers, seeded_book):
    # Initial update with If-Match: 1
    res = await client.put(
        f"/api/v1/books/{seeded_book}/story-bible/profiles",
        headers={**headers, "If-Match": "1"},
        json={
            "characters": {
                "林渊": {
                    "role": "主角",
                    "faction": "青云宗",
                    "origin": "青州落霞镇",
                    "bio": "身负残玉的散修遗孤",
                    "appearance": "眉目冷峻，腰悬青锋",
                    "tags": ["剑修", "谨慎"],
                }
            },
            "factions": {
                "青云宗": {
                    "leader": "玄微子",
                    "territory": "青州东麓",
                    "stance": "正道",
                    "overview": "百年剑修大派",
                }
            },
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["version"] == 2
    assert body["static_profiles"]["characters"]["林渊"]["role"] == "主角"
    assert body["static_profiles"]["factions"]["青云宗"]["leader"] == "玄微子"

    # Stale version must fail with 409
    conflict = await client.put(
        f"/api/v1/books/{seeded_book}/story-bible/profiles",
        headers={**headers, "If-Match": "1"},
        json={"characters": {"苏婉": {"role": "女主"}}},
    )
    assert conflict.status_code == 409

    # Fresh version merges without wiping previous entries
    res2 = await client.put(
        f"/api/v1/books/{seeded_book}/story-bible/profiles",
        headers={**headers, "If-Match": "2"},
        json={"characters": {"林渊": {"bio": "身负无舌青铜铃的散修遗孤"}, "苏婉": {"role": "盟友"}}},
    )
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["version"] == 3
    assert body2["static_profiles"]["characters"]["林渊"]["role"] == "主角"
    assert body2["static_profiles"]["characters"]["林渊"]["bio"] == "身负无舌青铜铃的散修遗孤"
    assert body2["static_profiles"]["characters"]["苏婉"]["role"] == "盟友"
    assert body2["static_profiles"]["factions"]["青云宗"]["territory"] == "青州东麓"


async def test_create_open_loop_auto_code_and_custom_code(client, headers, seeded_book):
    res1 = await client.post(
        f"/api/v1/books/{seeded_book}/open-loops",
        headers=headers,
        json={
            "title": "残碑缺字",
            "description": "祖师碑第三行被人刻意抹去",
            "opened_chapter": 4,
        },
    )
    assert res1.status_code == 201
    loop1 = res1.json()
    assert loop1["code"] == "LOOP-001"
    assert loop1["status"] == "open"
    assert loop1["opened_chapter"] == 4
    assert loop1["version"] == 1

    res2 = await client.post(
        f"/api/v1/books/{seeded_book}/open-loops",
        headers=headers,
        json={
            "title": "黑市密令",
            "description": "夜鸦传递的火漆密信",
            "status": "triggered",
            "opened_chapter": 9,
        },
    )
    assert res2.status_code == 201
    loop2 = res2.json()
    assert loop2["code"] == "LOOP-002"
    assert loop2["status"] == "triggered"

    # Duplicate code rejected with 409
    dup = await client.post(
        f"/api/v1/books/{seeded_book}/open-loops",
        headers=headers,
        json={"code": "LOOP-001", "title": "重复编号"},
    )
    assert dup.status_code == 409


async def test_story_bible_workspace_isolation(client, headers, seeded_book):
    store = get_store()
    await store.execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'other', :slug, :uid, :uid)",
        {"id": OTHER_WORKSPACE_ID, "slug": "other-" + OTHER_WORKSPACE_ID, "uid": USER_ID},
    )
    other_headers = {"X-Workspace-ID": OTHER_WORKSPACE_ID, "X-User-ID": USER_ID}

    r_get = await client.get(f"/api/v1/books/{seeded_book}/story-bible", headers=other_headers)
    assert r_get.status_code == 404

    r_put = await client.put(
        f"/api/v1/books/{seeded_book}/story-bible/profiles",
        headers={**other_headers, "If-Match": "1"},
        json={"characters": {"入侵者": {"role": "测试"}}},
    )
    assert r_put.status_code == 404

    r_post = await client.post(
        f"/api/v1/books/{seeded_book}/open-loops",
        headers=other_headers,
        json={"title": "越权伏笔"},
    )
    assert r_post.status_code == 404
