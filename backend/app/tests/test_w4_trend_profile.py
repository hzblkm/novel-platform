"""Tests for Trend & Style Profile v1.6 contract layer (M1 -> M4)."""

from __future__ import annotations

import json
from pathlib import Path
import uuid

import asyncpg
import jsonschema
import pytest

from app.core.deps import get_store
from app.modules.rag.service import upsert_chunk
from app.tests.conftest import USER_ID, WORKSPACE_ID

TEST_DB_DSN = "postgresql://novel:novel_dev_pass@localhost:5432/novel_test"
REPO_ROOT = Path(__file__).resolve().parents[3]
V16_SQL_PATH = REPO_ROOT / "backend" / "migrations" / "v16_trend_style_profile.sql"
PROFILE_SCHEMA_PATH = REPO_ROOT / "contracts" / "trend_style_profile.schema.json"


async def _apply_v16_migration() -> None:
    ddl = V16_SQL_PATH.read_text(encoding="utf-8")
    conn = await asyncpg.connect(TEST_DB_DSN)
    try:
        await conn.execute(ddl)
    finally:
        await conn.close()


# =============================================================================
# M1 Tests: Contract Schema, DB v16 Migration, Tiered PUA Guard, CRUD & Binding
# =============================================================================


@pytest.mark.asyncio
async def test_m1_v16_migration_idempotent_and_schema_present():
    # Apply v16 DDL twice to ensure full idempotency.
    await _apply_v16_migration()
    await _apply_v16_migration()

    store = get_store()
    tables = await store.fetch_all(
        "SELECT table_name FROM information_schema.tables "
        "WHERE table_schema = 'public' "
        "AND table_name IN ('trend_style_profiles', 'trend_style_profile_revisions')"
    )
    assert {r["table_name"] for r in tables} == {
        "trend_style_profiles",
        "trend_style_profile_revisions",
    }

    book_cols = await store.fetch_all(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name = 'books' "
        "AND column_name IN ('trend_profile_id', 'trend_profile_version')"
    )
    assert {r["column_name"] for r in book_cols} == {
        "trend_profile_id",
        "trend_profile_version",
    }

    chapter_cols = await store.fetch_all(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name = 'chapters' "
        "AND column_name IN ('style_dirty', 'style_dirty_reason', 'applied_profile_version')"
    )
    assert {r["column_name"] for r in chapter_cols} == {
        "style_dirty",
        "style_dirty_reason",
        "applied_profile_version",
    }

    alembic_file = REPO_ROOT / "backend" / "migrations" / "versions" / "0002_v16_trend_style_profile.py"
    assert alembic_file.exists()
    text = alembic_file.read_text(encoding="utf-8")
    assert 'down_revision: Union[str, None] = "0001_v15_outline"' in text


@pytest.mark.asyncio
async def test_m1_presets_conform_to_contract_schema(client, headers):
    contract_schema = json.loads(PROFILE_SCHEMA_PATH.read_text(encoding="utf-8"))

    res = await client.get("/api/v1/trend-profiles/presets", headers=headers)
    assert res.status_code == 200
    presets = res.json()
    keys = {p["preset_key"]: p for p in presets}
    assert {"fanqie_gaowu_v1", "qidian_longform_v1"}.issubset(keys.keys())

    for key in ("fanqie_gaowu_v1", "qidian_longform_v1"):
        preset = keys[key]
        create_res = await client.post(
            "/api/v1/trend-profiles",
            headers=headers,
            json={"name": preset["name"], "preset_key": key, "platform_target": preset["platform_target"]},
        )
        assert create_res.status_code == 201
        profile = create_res.json()
        instance = {
            "profile_id": profile["profile_id"],
            "workspace_id": profile["workspace_id"],
            "version": profile["version"],
            "name": profile["name"],
            "preset_key": profile["preset_key"],
            "source_kit_id": profile["source_kit_id"],
            "platform_target": profile["platform_target"],
            "status": profile["status"],
            "conflict_resolution_policy": profile["conflict_resolution_policy"],
            "premise_contract": profile["premise_contract"],
            "pacing_contract": profile["pacing_contract"],
            "style_lexicon": profile["style_lexicon"],
        }
        jsonschema.validate(instance=instance, schema=contract_schema)
        assert len(profile["style_lexicon"]["banned_phrases_top"]) <= 15
        assert 1 <= len(profile["style_lexicon"]["tone_anchor_samples"]) <= 2

    fanqie_rhythm = keys["fanqie_gaowu_v1"]["pacing_contract"]["chapter_rhythm"]
    qidian_rhythm = keys["qidian_longform_v1"]["pacing_contract"]["chapter_rhythm"]
    assert fanqie_rhythm["cliffhanger_required"] is True
    assert qidian_rhythm["cliffhanger_required"] is False
    assert fanqie_rhythm["word_count_max"] < qidian_rhythm["word_count_min"]


@pytest.mark.asyncio
async def test_m1_tiered_pua_guard_radar_preserves_metrics_while_deconstruct_and_rag_block(
    client, headers, seeded_book
):
    # 1. Simulate real Fanqie board export where ALL titles & intros contain PUA [\uE000-\uF8FF],
    #    while category, read_count, rank_diff, and last_chapter remain plaintext.
    pua_fanqie_payload = {
        "source_platform": "fanqie_male",
        "board_name": "番茄男频新书榜-乱码测试",
        "categories": [
            {
                "name": "都市高武",
                "category_id": "1001",
                "books": [
                    {
                        "rank": 1,
                        "bookid": "9001",
                        "title": "\ue515武：\ue203扑灭灾厄",
                        "author": "测试作者\ue111",
                        "category": "都市高武",
                        "reads": "26.1万",
                        "read_count": 261000,
                        "rank_diff": 4,
                        "last_chapter": "第97章 狮王的战旗升起来了，真正的底牌终于出场",
                        "intro": "【\ue515武+机制反杀】\ue300废柴开局觉醒异能。",
                    },
                    {
                        "rank": 2,
                        "bookid": "9002",
                        "title": "叠强：开局亮剑",
                        "author": "作者甲",
                        "category": "都市高武",
                        "reads": "18.7万",
                        "read_count": 187000,
                        "rank_diff": 2,
                        "last_chapter": "第125章 生死三分钟",
                        "intro": "穿越\ue123后主角遭追杀。",
                    },
                ],
            },
            {
                "name": "西方奇幻",
                "category_id": "1141",
                "books": [
                    {
                        "rank": 3,
                        "bookid": "9003",
                        "title": "\ue334骑士的终焉",
                        "author": "作者乙",
                        "category": "西方奇幻",
                        "reads": "16.0万",
                        "read_count": 160000,
                        "rank_diff": 0,
                        "last_chapter": "第86章 老鼠窝的密谋",
                        "intro": "\ue401帝国边界暗流涌动。",
                    }
                ],
            },
        ],
    }

    ingest_res = await client.post("/api/v1/prewriting/ingest", headers=headers, json=pua_fanqie_payload)
    assert ingest_res.status_code == 201
    data = ingest_res.json()
    assert data["pua_report"] is not None
    assert data["pua_report"]["has_pua"] is True
    assert data["pua_report"]["total_items"] == 3
    assert data["pua_report"]["contaminated_items"] == 3
    assert data["pua_report"]["clean_items"] == 0
    assert len(data["pua_warnings"]) >= 1

    # Preserved category numerical metrics and plaintext last_chapters despite 100% PUA titles.
    cat_stats = {c["category"]: c for c in data["pua_report"]["category_stats"]}
    assert cat_stats["都市高武"]["book_count"] == 2
    assert cat_stats["都市高武"]["avg_reads"] == 224000
    assert cat_stats["都市高武"]["surge_count"] == 2
    assert len(data["pua_report"]["plaintext_last_chapters"]) == 3
    assert "第97章 狮王的战旗升起来了" in data["pua_report"]["plaintext_last_chapters"][0]["last_chapter"]

    # MarketInsights & candidate_sparks must remain non-empty and free of PUA characters.
    sparks = data["market_insights"]["candidate_sparks"]
    assert len(sparks) == 3
    sparks_blob = json.dumps(sparks, ensure_ascii=False)
    assert not any("\ue000" <= ch <= "\uf8ff" for ch in sparks_blob)

    # 2. single_deconstruct MUST hard-block PUA text with 422.
    deconstruct_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "乱码测试样章",
                "sample_text": "第一章 \ue515幻：\ue203林砚在雨夜中觉醒了禁术。",
            },
        },
    )
    assert deconstruct_res.status_code == 422
    assert deconstruct_res.json()["error"]["code"] == "PUA_GARBLED_TEXT"

    # 3. RAG / Lore indexing MUST hard-block PUA text via API and service layer.
    lore_res = await client.post(
        f"/api/v1/books/{seeded_book}/lore",
        headers=headers,
        json={"filename": "garbled.md", "content": "设定文档：\ue301黑鸦领的禁忌法则。"},
    )
    assert lore_res.status_code == 422
    assert lore_res.json()["error"]["code"] == "PUA_GARBLED_TEXT"

    store = get_store()
    with pytest.raises(Exception) as exc_info:
        await upsert_chunk(
            store,
            workspace_id=WORKSPACE_ID,
            book_id=seeded_book,
            user_id=USER_ID,
            content="含乱码\ue444的正文片段",
            chapter_num=1,
        )
    assert getattr(exc_info.value, "status_code", None) == 422


@pytest.mark.asyncio
async def test_m1_freeze_profile_crud_optimistic_lock_binding_and_tenant_isolation(
    client, headers, seeded_book
):
    # 1. Generate a spark_card kit and freeze it into a Fanqie TrendStyleProfile.
    gen_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "spark_card",
            "payload": {
                "title": "极道情报录",
                "genre": "都市高武",
                "tags": ["都市高武", "信息差"],
            },
        },
    )
    assert gen_res.status_code == 201
    kit_id = gen_res.json()["kit_id"]

    freeze_res = await client.post(
        f"/api/v1/prewriting/kits/{kit_id}/freeze-profile",
        headers=headers,
        json={"platform_target": "fanqie", "preset_key": "fanqie_gaowu_v1"},
    )
    assert freeze_res.status_code == 201
    profile = freeze_res.json()
    profile_id = profile["profile_id"]
    assert profile["version"] == 1
    assert profile["source_kit_id"] == kit_id
    assert profile["platform_target"] == "fanqie"
    assert profile["conflict_resolution_policy"] == "ledger_gt_profile"

    # Revisions trail starts at v1 (initial).
    rev_res = await client.get(f"/api/v1/trend-profiles/{profile_id}/revisions", headers=headers)
    assert rev_res.status_code == 200
    revs = rev_res.json()
    assert len(revs) == 1
    assert revs[0]["version"] == 1
    assert revs[0]["change_scope"] == "initial"

    # 2. Optimistic locking enforcement on PATCH (428 missing / 409 stale / 200 match).
    missing_res = await client.patch(
        f"/api/v1/trend-profiles/{profile_id}",
        headers=headers,
        json={"name": "新名"},
    )
    assert missing_res.status_code == 428

    stale_res = await client.patch(
        f"/api/v1/trend-profiles/{profile_id}",
        headers={**headers, "If-Match": '"99"'},
        json={"name": "新名"},
    )
    assert stale_res.status_code == 409

    # Bind profile to seeded_book first (optimistic lock on book version).
    books_res = await client.get("/api/v1/books", headers=headers)
    assert books_res.status_code == 200
    book_row = next(b for b in books_res.json() if b["id"] == seeded_book)
    assert book_row["trend_profile_id"] is None  # Legacy compatibility

    bind_res = await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{book_row["version"]}"'},
        json={"profile_id": profile_id},
    )
    assert bind_res.status_code == 200
    bound = bind_res.json()
    assert bound["trend_profile_id"] == profile_id
    assert bound["trend_profile_version"] == 1

    # Instantiate another kit directly with platform_target="qidian".
    inst_res = await client.post(
        f"/api/v1/prewriting/blueprints/{kit_id}/instantiate",
        headers=headers,
        json={"branch_mode": "B_outline_first", "platform_target": "qidian"},
    )
    assert inst_res.status_code == 201
    inst_data = inst_res.json()
    assert inst_data["trend_profile_id"] is not None
    assert inst_data["trend_profile_version"] == 1

    # 3. Cross-workspace isolation.
    other_ws = str(uuid.uuid4())
    store = get_store()
    await store.execute(
        "INSERT INTO workspaces (id, name, slug, owner_id, created_by) "
        "VALUES (:id, 'other', :slug, :uid, :uid)",
        {"id": other_ws, "slug": "other-" + other_ws, "uid": USER_ID},
    )
    other_headers = {"X-Workspace-ID": other_ws, "X-User-ID": USER_ID}
    iso_get = await client.get(f"/api/v1/trend-profiles/{profile_id}", headers=other_headers)
    assert iso_get.status_code == 404


# =============================================================================
# M2 Tests: Phase-Sliced Injection, ledger > profile Priority & Workflow Tracking
# =============================================================================


@pytest.mark.asyncio
async def test_m2_phase_sliced_prompt_isolation_and_ledger_priority(client, headers, seeded_book):
    from app.modules.ledger.models import CharacterState, FactSnapshot, Foreshadow
    from app.modules.pipeline.dag import LiteLLMChapterLLM, PipelineContext, rag_retrieve_node
    from app.modules.rag.context_budget import build_chapter_context
    from app.modules.trend_profile.injector import render_draft_slice, render_outline_slice
    from app.modules.trend_profile.service import load_book_active_profile

    # Bind Fanqie preset to seeded_book
    p_res = await client.post(
        "/api/v1/trend-profiles",
        headers=headers,
        json={"name": "番茄隔离验证契约", "preset_key": "fanqie_gaowu_v1", "platform_target": "fanqie"},
    )
    assert p_res.status_code == 201
    profile_id = p_res.json()["profile_id"]

    books_res = await client.get("/api/v1/books", headers=headers)
    book_ver = next(b for b in books_res.json() if b["id"] == seeded_book)["version"]
    bind_res = await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{book_ver}"'},
        json={"profile_id": profile_id},
    )
    assert bind_res.status_code == 200

    store = get_store()
    profile = await load_book_active_profile(store, workspace_id=WORKSPACE_ID, book_id=seeded_book)
    assert profile is not None

    # Build PipelineContext and run rag_retrieve_node directly
    ctx = PipelineContext(
        store=store,
        queue=None,  # type: ignore[arg-type]
        workflow={
            "id": str(uuid.uuid4()),
            "workspace_id": WORKSPACE_ID,
            "created_by": USER_ID,
            "book_id": seeded_book,
            "chapter_num": 1,
        },
        artifacts={"style_preset": "fierce_action", "hint": "雨夜决战破局"},
    )
    await rag_retrieve_node(ctx)

    llm = LiteLLMChapterLLM()
    outline_msgs = llm._outline_messages(ctx)
    draft_msgs = llm._draft_messages(ctx)
    outline_user = outline_msgs[1]["content"]
    draft_user = draft_msgs[1]["content"]

    # Outline gets premise + pacing + golden chapter 1 beat ONLY (no banned phrases, no tone anchor samples)
    assert profile.premise_contract.subgenre in outline_user
    assert "黄金第 1 章必中节点" in outline_user
    assert "嘴角勾起一抹弧度" not in outline_user
    assert profile.style_lexicon.tone_anchor_samples[0][:30] not in outline_user

    # Draft gets top-15 banned phrases + tone anchor samples + rhythm ONLY (no full-only phrase, no premise dump)
    assert "嘴角勾起一抹弧度" in draft_user
    assert profile.style_lexicon.tone_anchor_samples[0][:30] in draft_user
    assert "蓄势待发的猎豹" not in draft_user  # full-lexicon-only item MUST stay out of draft prompt
    assert profile.premise_contract.anti_trope_twist not in draft_user

    # ledger > profile truncation priority under tight token budget
    snap = FactSnapshot(
        character_states={"林砚": CharacterState(realm="淬体境三重", psychological="冷静")},
        foreshadowing={"F1": Foreshadow(status="open", note="黑鸦领密信去向", setup_chapter=1)},
    )
    tight_bundle = build_chapter_context(
        style_preset="动作快节奏",
        chapter_outline="第2章细纲",
        previous_snapshot=snap,
        active_loops=[{"code": "F1", "title": "黑鸦领密信去向"}],
        rag_hits=[],
        profile_slice=render_draft_slice(profile, chapter_num=2),
        budget_tokens=340,
    )
    rendered_tight = tight_bundle.render()
    assert tight_bundle.truncated is True
    assert "上一章15维快照" in rendered_tight
    assert "淬体境三重" in rendered_tight
    assert "常驻未闭合伏笔" in rendered_tight
    assert "黑鸦领密信去向" in rendered_tight
    # Strategy slice has lower priority than snapshot & loops, so it yields under tight budget
    assert profile.style_lexicon.tone_anchor_samples[0][:25] not in rendered_tight
    assert profile.style_lexicon.tone_anchor_samples[1][:25] not in rendered_tight
    assert "ledger > profile" in render_outline_slice(profile, chapter_num=1)


@pytest.mark.asyncio
async def test_m2_workflow_tracks_applied_profile_version_and_l3_beats_alignment(
    client, headers, seeded_book, queue
):
    store = get_store()

    # 1. Create Qidian profile and instantiate bound book (B_outline_first)
    p_res = await client.post(
        "/api/v1/trend-profiles",
        headers=headers,
        json={"name": "起点长篇验证契约", "preset_key": "qidian_longform_v1", "platform_target": "qidian"},
    )
    assert p_res.status_code == 201
    profile_id = p_res.json()["profile_id"]

    books_res = await client.get("/api/v1/books", headers=headers)
    seeded_ver = next(b for b in books_res.json() if b["id"] == seeded_book)["version"]
    bind_res = await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{seeded_ver}"'},
        json={"profile_id": profile_id},
    )
    assert bind_res.status_code == 200

    # Generate L2 volumes + L3 beats on bound book -> verifies >=1000 char outline & Qidian word budget (~3400)
    vol_res = await client.post(
        f"/api/v1/books/{seeded_book}/volumes/generate",
        headers=headers,
        json={"volume_count": 1, "chapters_per_volume": 10},
    )
    assert vol_res.status_code == 200
    batch_res = await client.post(
        f"/api/v1/books/{seeded_book}/volumes/1/beats/batch",
        headers=headers,
        json={"chapter_start": 1, "chapter_count": 2},
    )
    assert batch_res.status_code == 200
    ch1_outline = batch_res.json()["chapters"][0]
    assert ch1_outline["outline_word_count"] >= 1000
    assert sum(b["word_budget"] for b in ch1_outline["beats"]) >= 2800
    assert "黄金第1章风向锚点" in ch1_outline["beats"][0]["detail"]

    # Run workflow on bound book -> applied_profile_version recorded as 1
    wf_start = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/workflow/start",
        headers=headers,
        params={"auto_confirm": "true"},
    )
    assert wf_start.status_code == 202
    await queue.drain()

    ch_row = await store.fetch_one(
        "SELECT applied_profile_version, style_dirty FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert ch_row is not None
    assert int(ch_row["applied_profile_version"]) == 1

    # 2. Unbound legacy book executes same workflow cleanly with applied_profile_version=NULL
    legacy_book_res = await client.post(
        "/api/v1/books",
        headers=headers,
        json={"title": "旧版兼容作品"},
    )
    assert legacy_book_res.status_code == 201
    legacy_book_id = legacy_book_res.json()["id"]
    assert legacy_book_res.json()["trend_profile_id"] is None

    legacy_wf = await client.post(
        f"/api/v1/books/{legacy_book_id}/chapters/1/workflow/start",
        headers=headers,
        params={"auto_confirm": "true"},
    )
    assert legacy_wf.status_code == 202
    await queue.drain()

    legacy_ch = await store.fetch_one(
        "SELECT applied_profile_version, style_dirty FROM chapters WHERE book_id = :book AND num = 1",
        {"book": legacy_book_id},
    )
    assert legacy_ch is not None
    assert legacy_ch["applied_profile_version"] is None
    assert legacy_ch["style_dirty"] is False


# =============================================================================
# M3 Tests: dirty-rewrite Change-Scope Coupling & Ledger-Invariant Style Rewrite
# =============================================================================


@pytest.mark.asyncio
async def test_m3_patch_profile_change_scope_and_dirty_rules(client, headers, seeded_book):
    store = get_store()

    # Create and bind Fanqie profile (v1)
    p_res = await client.post(
        "/api/v1/trend-profiles",
        headers=headers,
        json={"name": "变更域校验契约", "preset_key": "fanqie_gaowu_v1", "platform_target": "fanqie"},
    )
    assert p_res.status_code == 201
    profile = p_res.json()
    profile_id = profile["profile_id"]

    books_res = await client.get("/api/v1/books", headers=headers)
    book_ver = next(b for b in books_res.json() if b["id"] == seeded_book)["version"]
    bind_res = await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{book_ver}"'},
        json={"profile_id": profile_id},
    )
    assert bind_res.status_code == 200

    # Seed Ch1 (published + prose), Ch2 (unpublished draft + prose), Ch3 (empty draft), plus clean snapshots
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, applied_profile_version, created_by) "
        "VALUES "
        "(:ws, :book, 1, 'ch1', '雨夜中林砚嘴角勾起一抹弧度，空气仿佛凝固。', 'published', true, 24, 1, :uid), "
        "(:ws, :book, 2, 'ch2', '次日清晨，苏清衡深吸一口气，眼神微冷。', 'draft', false, 20, 1, :uid), "
        "(:ws, :book, 3, 'ch3', '', 'writing', false, 0, NULL, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES "
        "(:ws, :book, 1, '{}'::jsonb, false, :uid), "
        "(:ws, :book, 2, '{}'::jsonb, false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    # Case A: style_lexicon ONLY update -> marks BOTH published and draft non-empty chapters style_dirty=true;
    # syncs books.trend_profile_version -> 2; leaves empty chapter & fact_snapshots.is_dirty untouched.
    updated_lexicon = dict(profile["style_lexicon"])
    updated_lexicon["banned_phrases_top"] = [*profile["style_lexicon"]["banned_phrases_top"][:11], "冷笑一声"]
    patch_style = await client.patch(
        f"/api/v1/trend-profiles/{profile_id}",
        headers={**headers, "If-Match": '"1"'},
        json={"style_lexicon": updated_lexicon},
    )
    assert patch_style.status_code == 200
    body_a = patch_style.json()
    assert body_a["change_scope"] == "style_lexicon_only"
    assert body_a["profile"]["version"] == 2
    assert body_a["synced_books_count"] == 1
    assert body_a["marked_style_dirty_chapters"] == 2
    assert body_a["historical_chapters_preserved"] is False

    chapters_after_a = {
        int(r["num"]): r
        for r in await store.fetch_all(
            "SELECT num, style_dirty, applied_profile_version FROM chapters WHERE book_id = :book",
            {"book": seeded_book},
        )
    }
    assert chapters_after_a[1]["style_dirty"] is True
    assert chapters_after_a[2]["style_dirty"] is True  # unpublished draft WITH prose also marked!
    assert chapters_after_a[3]["style_dirty"] is False  # empty unwritten chapter stays clean!
    assert int(chapters_after_a[1]["applied_profile_version"]) == 1  # historical applied version kept
    assert int(chapters_after_a[2]["applied_profile_version"]) == 1

    book_row = await store.fetch_one("SELECT trend_profile_version FROM books WHERE id = :book", {"book": seeded_book})
    assert book_row is not None and int(book_row["trend_profile_version"]) == 2

    dirty_snaps = await store.fetch_all(
        "SELECT chapter_num FROM fact_snapshots WHERE book_id = :book AND is_dirty = true",
        {"book": seeded_book},
    )
    assert dirty_snaps == []

    # Reset style_dirty to test Case B: premise_contract / platform_target change must NOT dirty history
    await store.execute(
        "UPDATE chapters SET style_dirty = false, style_dirty_reason = '' WHERE book_id = :book",
        {"book": seeded_book},
    )
    updated_premise = {
        **profile["premise_contract"],
        "core_hook": "变更为长线谋略与跨卷铺垫核心冲突",
    }
    patch_premise = await client.patch(
        f"/api/v1/trend-profiles/{profile_id}",
        headers={**headers, "If-Match": '"2"'},
        json={"platform_target": "qidian", "premise_contract": updated_premise},
    )
    assert patch_premise.status_code == 200
    body_b = patch_premise.json()
    assert body_b["change_scope"] == "premise_or_platform"
    assert body_b["profile"]["version"] == 3
    assert body_b["marked_style_dirty_chapters"] == 0
    assert body_b["historical_chapters_preserved"] is True

    chapters_after_b = await store.fetch_all(
        "SELECT style_dirty FROM chapters WHERE book_id = :book", {"book": seeded_book}
    )
    assert all(r["style_dirty"] is False for r in chapters_after_b)


def test_m3_diff_fact_snapshots_normalizes_whitespace_and_list_order():
    from app.modules.ledger.diff import diff_fact_snapshots
    from app.modules.ledger.models import CharacterState, FactSnapshot, PlotNode

    snap_before = FactSnapshot(
        character_states={
            "C1": CharacterState(
                realm="炼气   九层\n巅峰",
                abilities=["潜影步", "裂空斩"],
                psychological="冷静  克制",
                relations={"C2": 10},
                key_event="雨夜  击退追兵",
            )
        },
        plot_nodes={
            "N1": PlotNode(
                keywords=["密信", "黑鸦领"],
                summary="林砚截获密信",
                characters=["苏清衡", "林砚"],
                storyline="主线",
            )
        },
    )
    snap_same_semantics = FactSnapshot(
        character_states={
            "C1": CharacterState(
                realm="炼气 九层 巅峰",
                abilities=["裂空斩", "潜影步"],
                psychological="冷静 克制",
                relations={"C2": 10},
                key_event="雨夜 击退追兵",
            )
        },
        plot_nodes={
            "N1": PlotNode(
                keywords=["黑鸦领", "密信"],
                summary="林砚截获密信",
                characters=["林砚", "苏清衡"],
                storyline="主线",
            )
        },
    )
    assert diff_fact_snapshots(snap_before, snap_same_semantics) == []

    snap_drifted = snap_same_semantics.model_copy(deep=True)
    snap_drifted.character_states["C1"].realm = "筑基初期"
    diffs = diff_fact_snapshots(snap_before, snap_drifted)
    assert len(diffs) == 1
    assert diffs[0]["dimension"] == "character_states"
    assert diffs[0]["key"] == "C1"


@pytest.mark.asyncio
async def test_m3_style_rewrite_invariant_guard_lock_and_422_drift_rejection(
    client, headers, seeded_book, queue
):
    from app.modules.pipeline.style_rewrite import rewrite_chapter_style

    store = get_store()

    # Bind Fanqie profile and execute Ch1 workflow
    p_res = await client.post(
        "/api/v1/trend-profiles",
        headers=headers,
        json={"name": "润色不变性护栏契约", "preset_key": "fanqie_gaowu_v1", "platform_target": "fanqie"},
    )
    assert p_res.status_code == 201
    profile = p_res.json()
    profile_id = profile["profile_id"]

    books_res = await client.get("/api/v1/books", headers=headers)
    book_ver = next(b for b in books_res.json() if b["id"] == seeded_book)["version"]
    await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{book_ver}"'},
        json={"profile_id": profile_id},
    )

    wf_start = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/workflow/start",
        headers=headers,
        params={"auto_confirm": "true"},
    )
    assert wf_start.status_code == 202
    await queue.drain()

    # Inject banned phrases into Chapter 1 body, then bump style_lexicon -> marks Ch1 style_dirty=True
    dirty_text = (
        "第1章正文。雨夜里，林砚嘴角勾起一抹弧度，空气仿佛凝固，"
        "对手瞳孔骤缩。他伸手拿起旧箱子里的钥匙，转身走入了夜色。"
    )
    ch1_row = await store.fetch_one(
        "SELECT version FROM chapters WHERE book_id = :book AND num = 1", {"book": seeded_book}
    )
    assert ch1_row is not None
    await store.execute(
        "UPDATE chapters SET content = :txt, word_count = :wc, version = version + 1 WHERE book_id = :book AND num = 1",
        {"txt": dirty_text, "wc": len(dirty_text), "book": seeded_book},
    )
    # Also plant Chapter 2 snapshot clean to verify style rewrite does NOT trigger mark_downstream_dirty
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 2, '{}'::jsonb, false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )

    new_lex = {
        **profile["style_lexicon"],
        "banned_phrases_top": [*profile["style_lexicon"]["banned_phrases_top"][:11], "冷笑连连"],
    }
    patch_res = await client.patch(
        f"/api/v1/trend-profiles/{profile_id}",
        headers={**headers, "If-Match": '"1"'},
        json={"style_lexicon": new_lex},
    )
    assert patch_res.status_code == 200

    ch1_dirty = await store.fetch_one(
        "SELECT version, style_dirty, content FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert ch1_dirty is not None and ch1_dirty["style_dirty"] is True
    cur_ver = int(ch1_dirty["version"])

    # Missing If-Match -> 428; Stale If-Match -> 409
    no_lock = await client.post(f"/api/v1/books/{seeded_book}/chapters/1/style-rewrite", headers=headers)
    assert no_lock.status_code == 428

    stale_lock = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/style-rewrite",
        headers={**headers, "If-Match": '"999"'},
    )
    assert stale_lock.status_code == 409

    # Test 422 LEDGER_INVARIANT_VIOLATION rejection BEFORE accepting clean rewrite
    def _drifting_rewriter(_messages, body, _full, _changes):
        drifted_changes = [
            {
                "kind": "character_state_change",
                "character_id": "林砚",
                "realm": "非法篡改境界",
                "key_event": "钥匙现身",
            },
            {
                "kind": "conflict_progress",
                "conflict_id": "K1",
                "status": "已完结",
                "progress_event": "篡改冲突结果",
            },
        ]
        return body + "\n---CHANGES---\n" + json.dumps(drifted_changes, ensure_ascii=False)

    with pytest.raises(Exception) as drift_exc:
        await rewrite_chapter_style(
            store,
            queue,
            workspace_id=WORKSPACE_ID,
            user_id=USER_ID,
            book_id=seeded_book,
            chapter_num=1,
            expected_version=cur_ver,
            max_retries=1,
            rewriter=_drifting_rewriter,
        )
    assert getattr(drift_exc.value, "status_code", None) == 422
    assert getattr(drift_exc.value, "code", None) == "LEDGER_INVARIANT_VIOLATION"
    assert len(getattr(drift_exc.value, "details", {}).get("ledger_diff") or []) >= 1

    # Verify DB untouched after 422 rejection
    after_reject = await store.fetch_one(
        "SELECT version, style_dirty, content FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert after_reject is not None
    assert int(after_reject["version"]) == cur_ver
    assert after_reject["style_dirty"] is True
    assert after_reject["content"] == dirty_text

    # Valid mock style-rewrite succeeds, removes banned hits, clears style_dirty, updates applied_profile_version,
    # leaves downstream snapshots clean, and enqueues recompute_lore_chunks.
    rewrite_res = await client.post(
        f"/api/v1/books/{seeded_book}/chapters/1/style-rewrite",
        headers={**headers, "If-Match": f'"{cur_ver}"'},
    )
    assert rewrite_res.status_code == 200
    rw = rewrite_res.json()
    assert rw["style_dirty"] is False
    assert rw["applied_profile_version"] == 2
    assert rw["banned_hits_before"] >= 3
    assert rw["banned_hits_after"] < rw["banned_hits_before"]
    assert rw["banned_hits_after"] == 0
    assert rw["ledger_diff"] == []
    assert rw["version"] == cur_ver + 1
    assert "嘴角勾起一抹弧度" not in rw["content"]
    assert "空气仿佛凝固" not in rw["content"]
    assert "瞳孔骤缩" not in rw["content"]

    ch2_snap = await store.fetch_one(
        "SELECT is_dirty FROM fact_snapshots WHERE book_id = :book AND chapter_num = 2",
        {"book": seeded_book},
    )
    assert ch2_snap is not None and ch2_snap["is_dirty"] is False
    recompute_jobs = [
        job for job in queue.enqueued if job[0] == "recompute_lore_chunks" and int(job[1]["chapter_num"]) == 1
    ]
    assert len(recompute_jobs) >= 2


# =============================================================================
# M4 Tests: Zero-LLM Rule Scan Auto-Dirty, Sidecar Hint & Platform Pacing Eval
# =============================================================================


@pytest.mark.asyncio
async def test_m4_hard_gates_zero_llm_rule_scan_auto_marks_style_dirty_and_sidecar_hint(
    client, headers, seeded_book, queue
):
    from app.modules.pipeline.dag import (
        PipelineContext,
        _build_sidecar_snapshot,
        hard_gates_node,
        ledger_commit_node,
        rag_retrieve_node,
    )

    p_res = await client.post(
        "/api/v1/trend-profiles",
        headers=headers,
        json={"name": "零LLM后置扫描契约", "preset_key": "fanqie_gaowu_v1", "platform_target": "fanqie"},
    )
    assert p_res.status_code == 201
    profile_id = p_res.json()["profile_id"]

    books_res = await client.get("/api/v1/books", headers=headers)
    book_ver = next(b for b in books_res.json() if b["id"] == seeded_book)["version"]
    await client.put(
        f"/api/v1/books/{seeded_book}/trend-profile",
        headers={**headers, "If-Match": f'"{book_ver}"'},
        json={"profile_id": profile_id},
    )

    store = get_store()
    sloppy_draft = (
        "第1章正文。他宛如蓄势待发的猎豹扑向敌阵，此刻命运的齿轮已经转动，令人难以置信的是他竟然毫发无伤。\n"
        '---CHANGES---\n[{"kind": "conflict_progress", "conflict_id": "K1", "status": "进行中", "progress_event": "突围成功"}]'
    )
    ctx = PipelineContext(
        store=store,
        queue=queue,
        workflow={
            "id": str(uuid.uuid4()),
            "workspace_id": WORKSPACE_ID,
            "created_by": USER_ID,
            "book_id": seeded_book,
            "chapter_num": 1,
        },
        artifacts={"style_preset": "fierce_action", "draft": sloppy_draft},
    )
    await rag_retrieve_node(ctx)
    sidecar_prompt_ctx = _build_sidecar_snapshot(ctx)
    assert "番茄免费留存" in sidecar_prompt_ctx

    await hard_gates_node(ctx)
    metrics = ctx.artifacts["profile_style_metrics"]
    assert metrics["banned_hit_count"] >= 2
    assert metrics["should_mark_style_dirty"] is True
    assert any(
        ev == "gate_warning" and data.get("source") == "local" and any("禁用词库" in w for w in (data.get("warnings") or []))
        for ev, data in ctx.events
    )

    await ledger_commit_node(ctx)
    await queue.drain()

    ch1 = await store.fetch_one(
        "SELECT style_dirty, style_dirty_reason, applied_profile_version FROM chapters WHERE book_id = :book AND num = 1",
        {"book": seeded_book},
    )
    assert ch1 is not None
    assert ch1["style_dirty"] is True
    assert "禁用词" in ch1["style_dirty_reason"]
    assert int(ch1["applied_profile_version"]) == 1


@pytest.mark.asyncio
async def test_m4_eval_check_endpoint_supports_pacing_fanqie_and_qidian(client, headers):
    pacing_file = REPO_ROOT / "evals" / "pacing_cases.jsonl"
    assert pacing_file.exists()
    cases = [
        json.loads(line)
        for line in pacing_file.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    assert len(cases) == 20

    for case in cases:
        resp = await client.post(
            "/api/v1/evals/check",
            headers=headers,
            json={
                "case_id": case["id"],
                "category": case["category"],
                "planted_chapter": case["planted_chapter"],
                "test_chapter": case["test_chapter"],
                "world_state_snapshot": case["world_state_snapshot"],
                "open_loops": case["open_loops"],
                "draft_excerpt": case["draft_excerpt"],
                "platform_target": case["platform_target"],
            },
        )
        assert resp.status_code == 200, case["id"]
        data = resp.json()
        assert data["passed"] is bool(case["expected_pass"]), f"mismatch on {case['id']}: {data}"
        assert data["metrics"]["platform_target"] == case["platform_target"]

    # Ensure existing consistency eval check remains untouched
    consistency_res = await client.post(
        "/api/v1/evals/check",
        headers=headers,
        json={
            "case_id": "SMK-1",
            "category": "hard_constraint",
            "draft_excerpt": "她这波操作直接拉胯。",
        },
    )
    assert consistency_res.status_code == 200
    assert consistency_res.json()["passed"] is False


# =============================================================================
# M4.5 Tests: Deconstruct/Remix Auto-Prefill Profile Draft & HITL Freeze Flow
# =============================================================================


@pytest.mark.asyncio
async def test_m45_single_deconstruct_prefills_profile_draft_and_partial_fallback(client, headers):
    from app.modules.trend_profile.presets import FANQIE_TONE_SAMPLES, PRESETS

    # 1. Multi-chapter sample -> full kit prefill (tone_anchor_samples + 3 golden chapters + premise)
    sample_three_ch = (
        "第一章 铜门夜敲\n"
        "锈迹斑斑的铜门在林夜面前颤动，檐角雨水顺着青石板淌进门缝。\n"
        "“三年前旧码头那场大火，究竟是谁签的放行条？”黑衣执事把怀表按在桌上。\n"
        "林夜抬眼盯着对方袖口暗纹，没有退半步，只把半张焦黄货单拍在灯光下。\n"
        "第二章 暗账反杀\n"
        "次日清晨，货栈外早已围满赵家打手，铁索锁死了唯一退路。\n"
        "“想拿货栈抵债？先问问巡夜司同不同意！”林夜甩出盖着火漆的验尸文书。\n"
        "话音未落，门外忽然响起急促铜锣，赵家主事的脸色当场僵住。\n"
        "第三章 风雪密令\n"
        "夜雪落满渡口石阶，林夜刚清点完截胡的三箱源石，怀里密匣骤然发烫。\n"
        "“城主府点名要见那名外门弃徒？”他摩挲着暗格底牌，冷声笑了起来。\n"
        "风雪深处，两盏赤红灯笼正贴着河堤无声逼近。"
    )
    dec_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "铜门暗账录",
                "genre": "都市高武 · 暗账反杀",
                "sample_text": sample_three_ch,
            },
        },
    )
    assert dec_res.status_code == 201
    kit_id = dec_res.json()["kit_id"]

    draft_res = await client.get(
        f"/api/v1/prewriting/kits/{kit_id}/profile-draft",
        headers=headers,
        params={"platform_target": "fanqie"},
    )
    assert draft_res.status_code == 200
    draft = draft_res.json()
    assert draft["field_sources"]["premise_contract"] == "kit:single_deconstruct"
    assert draft["field_sources"]["golden_3_chapters"] == "kit:single_deconstruct"
    assert draft["field_sources"]["tone_anchor_samples"] == "kit:single_deconstruct"
    assert draft["premise_contract"]["subgenre"] == "都市高武 · 暗账反杀"
    assert len(draft["style_lexicon"]["tone_anchor_samples"]) >= 1
    assert "锈迹斑斑的铜门" in draft["style_lexicon"]["tone_anchor_samples"][0]
    assert draft["style_lexicon"]["tone_anchor_samples"][0] != FANQIE_TONE_SAMPLES[0]

    g3 = draft["pacing_contract"]["golden_3_chapters"]
    assert [b["chapter_num"] for b in g3] == [1, 2, 3]
    assert "铜门" in g3[0]["must_hit"]
    assert "暗账" in g3[1]["must_hit"]
    assert "密令" in g3[2]["must_hit"]

    # 2. Short 1-paragraph sample (<2 segments) -> Ch1 extracted while missing Ch2-3 fall back to preset
    short_sample = "独行刀客沈锋在风雪客栈里擦拭断刃，门外马蹄声骤停，三名仇敌踢开木门拔刀逼近。"
    short_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "single_deconstruct",
            "payload": {
                "benchmark_title": "断刃风雪夜",
                "genre": "古典武侠",
                "sample_text": short_sample,
            },
        },
    )
    assert short_res.status_code == 201
    short_kit_id = short_res.json()["kit_id"]

    short_draft = (
        await client.get(
            f"/api/v1/prewriting/kits/{short_kit_id}/profile-draft",
            headers=headers,
            params={"platform_target": "qidian"},
        )
    ).json()
    assert short_draft["field_sources"]["golden_3_chapters"] == "kit+preset"
    assert short_draft["field_sources"]["tone_anchor_samples"] == "kit:single_deconstruct"
    assert "沈锋" in short_draft["style_lexicon"]["tone_anchor_samples"][0]
    assert "沈锋" in short_draft["pacing_contract"]["golden_3_chapters"][0]["must_hit"]
    qidian_preset_ch2 = PRESETS["qidian_longform_v1"].pacing_contract.golden_3_chapters[1].must_hit
    assert short_draft["pacing_contract"]["golden_3_chapters"][1]["must_hit"] == qidian_preset_ch2


@pytest.mark.asyncio
async def test_m45_forge_remix_prefills_profile_draft_from_upstream_deconstructs(client, headers):
    kit_a = (
        await client.post(
            "/api/v1/prewriting/blueprints/generate",
            headers=headers,
            json={
                "mode": "single_deconstruct",
                "payload": {
                    "benchmark_title": "青铜日晷",
                    "genre": "悬疑高武",
                    "sample_text": (
                        "第1章 暴雨浇在青铜日晷上，指针倒转半格，沈迟握紧铁尺站在钟楼阴影下。\n"
                        "“你真敢在子时敲响钟楼警铃？”身旁同伴压低嗓音。\n"
                        "第2章 钟声震碎雾气，隐藏石阶露出半截古老碑文。\n"
                        "第3章 幕后势力派出巡检队围堵钟楼，沈迟亮出日晷印记反客为主。"
                    ),
                },
            },
        )
    ).json()["kit_id"]

    kit_b = (
        await client.post(
            "/api/v1/prewriting/blueprints/generate",
            headers=headers,
            json={
                "mode": "single_deconstruct",
                "payload": {
                    "benchmark_title": "玄铁马蹄",
                    "genre": "边塞权谋",
                    "sample_text": (
                        "第1章 边城风沙裹挟着玄铁马蹄声撞向北门，校尉陈牧把虎符按在箭垛上。\n"
                        "“粮道断了三天，谁再退半步军法处置！”他抽刀立威。\n"
                        "第2章 夜袭劫回半队粮草，俘虏口供指向郡守暗库。\n"
                        "第3章 大雪封山之际，敌军主将亲率重骑压境。"
                    ),
                },
            },
        )
    ).json()["kit_id"]

    remix_res = await client.post(
        "/api/v1/prewriting/blueprints/generate",
        headers=headers,
        json={
            "mode": "forge_remix",
            "payload": {
                "title": "日晷破边关",
                "slots": [
                    {"type": "kit", "kit_id": kit_a, "weight": 60, "elements": ["world", "style", "golden_finger"]},
                    {"type": "kit", "kit_id": kit_b, "weight": 40, "elements": ["protagonist", "pacing", "emotion"]},
                ],
            },
        },
    )
    assert remix_res.status_code == 201
    remix_kit_id = remix_res.json()["kit_id"]

    draft_res = await client.get(
        f"/api/v1/prewriting/kits/{remix_kit_id}/profile-draft",
        headers=headers,
        params={"platform_target": "fanqie"},
    )
    assert draft_res.status_code == 200
    draft = draft_res.json()
    assert draft["field_sources"]["tone_anchor_samples"] == "kit:forge_remix"
    assert draft["field_sources"]["golden_3_chapters"] == "kit:forge_remix"
    assert any("青铜日晷" in s for s in draft["style_lexicon"]["tone_anchor_samples"])
    assert any("边城风沙" in b["must_hit"] for b in draft["pacing_contract"]["golden_3_chapters"])


@pytest.mark.asyncio
async def test_m45_hitl_freeze_overrides_and_banned_limit_validation(client, headers):
    kit_id = (
        await client.post(
            "/api/v1/prewriting/blueprints/generate",
            headers=headers,
            json={
                "mode": "spark_card",
                "payload": {"title": "人工拍板校验案", "genre": "都市脑洞", "tags": ["信息差", "快节奏"]},
            },
        )
    ).json()["kit_id"]

    # Over 15 banned phrases MUST trigger 422 validation error
    too_many = await client.post(
        f"/api/v1/prewriting/kits/{kit_id}/freeze-profile",
        headers=headers,
        json={
            "platform_target": "fanqie",
            "banned_phrases_top": [f"禁词{i}" for i in range(16)],
        },
    )
    assert too_many.status_code == 422

    # Valid HITL edited submission overrides draft cleanly and persists in TrendStyleProfile
    custom_sample = "铁闸缓缓升起，陆渊没有多看监控一眼，只把沾着泥水的出入证拍在安保桌面：“核对编号，我有两分钟进场时间。”"
    frozen_res = await client.post(
        f"/api/v1/prewriting/kits/{kit_id}/freeze-profile",
        headers=headers,
        json={
            "platform_target": "fanqie",
            "name": "人工精修终版契约",
            "premise_contract": {
                "subgenre": "都市情报差 · 实操逆袭",
                "core_hook": "人工修改：开局两分钟倒计时拿证破局",
                "anti_trope_twist": "主角用规则漏洞与公开账簿反制上位者",
                "hard_taboos": ["禁止无代价机械降神", "禁止配角强行降智送死"],
            },
            "golden_3_chapters": [
                {"chapter_num": 1, "must_hit": "人工节拍Ch1：两分钟进场倒计时", "hook_type": "门禁警报触发"},
                {"chapter_num": 2, "must_hit": "人工节拍Ch2：反向核验拿回凭证", "hook_type": "幕后名单浮出"},
                {"chapter_num": 3, "must_hit": "人工节拍Ch3：当众反杀旧派系主事", "hook_type": "更高层级加密档案"},
            ],
            "banned_phrases_top": ["嘴角勾起一抹弧度", "空气仿佛凝固", "瞳孔骤缩"],
            "tone_anchor_samples": [custom_sample],
        },
    )
    assert frozen_res.status_code == 201
    prof = frozen_res.json()
    assert prof["name"] == "人工精修终版契约"
    assert prof["premise_contract"]["core_hook"] == "人工修改：开局两分钟倒计时拿证破局"
    assert prof["pacing_contract"]["golden_3_chapters"][0]["must_hit"] == "人工节拍Ch1：两分钟进场倒计时"
    assert prof["style_lexicon"]["banned_phrases_top"] == ["嘴角勾起一抹弧度", "空气仿佛凝固", "瞳孔骤缩"]
    assert prof["style_lexicon"]["tone_anchor_samples"] == [custom_sample]

    revs = (
        await client.get(f"/api/v1/trend-profiles/{prof['profile_id']}/revisions", headers=headers)
    ).json()
    assert len(revs) == 1
    assert revs[0]["snapshot"]["name"] == "人工精修终版契约"




