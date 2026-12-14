"""W1 Day 3–5 acceptance tests: memory engine, hybrid retrieval, layered gates."""

import json

import pytest

from app.core.deps import get_store
from app.modules.ledger.models import FactSnapshot
from app.modules.ledger.reducer import apply_changes, derive_loop_actions, parse_changes
from app.modules.ledger.service import (
    active_foreshadows,
    load_snapshot,
    save_snapshot,
    sync_open_loops,
)
from app.modules.pipeline.deslop import scan_deslop
from app.modules.pipeline.gates import run_local_gates
from app.modules.pipeline.semantic import (
    MockLLM,
    SSE_EVENTS,
    parse_verdict,
    run_sidecar,
)
from app.modules.rag.context_budget import build_chapter_context
from app.modules.rag.embedding import MockEmbedding
from app.modules.rag.service import index_document, search
from app.tests.conftest import BOOK_ID, USER_ID, WORKSPACE_ID


def _draft(changes: list[dict]) -> str:
    return "第一章正文，主角走进雨夜。\n---CHANGES---\n" + json.dumps(changes, ensure_ascii=False)


@pytest.mark.asyncio
async def test_snapshot_three_chapters_and_open_loops(seeded_book):
    store = get_store()
    previous = FactSnapshot()

    # Chapter 1: setup the foreshadow and change character state.
    changes1 = parse_changes(
        _draft(
            [
                {
                    "kind": "foreshadow_action",
                    "foreshadow_id": "F1",
                    "action": "setup",
                    "tier": "T1",
                    "note": "丢失的钥匙",
                },
                {
                    "kind": "character_state_change",
                    "character_id": "C1",
                    "realm": "筑基期",
                    "added_abilities": ["御剑术"],
                    "relations": {"C2": 5},
                },
            ]
        )
    )
    first = apply_changes(previous, changes1, chapter_num=1)
    assert len(first.dimension_names) == 15
    assert first.foreshadowing["F1"].status == "open"
    await save_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=1,
        snapshot=first, user_id=USER_ID,
    )
    await sync_open_loops(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        actions=derive_loop_actions(changes1, 1),
    )

    # Chapter 2: progress the loop, conflict + time + location changes.
    changes2 = parse_changes(
        _draft(
            [
                {"kind": "foreshadow_action", "foreshadow_id": "F1", "action": "progress", "note": "找到线索"},
                {"kind": "conflict_progress", "conflict_id": "K1", "status": "进行中", "progress_event": "进入密室"},
                {"kind": "character_move", "character_id": "C1", "origin": "烈焰谷", "destination": "天剑宗"},
                {"kind": "time_advance", "chapter_num": 2, "period": "夜", "elapsed": "三日", "event": "抵达宗门"},
            ]
        )
    )
    second = apply_changes(await load_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=1
    ), changes2, chapter_num=2)
    assert second.foreshadowing["F1"].status == "open"
    assert second.character_states["C1"].realm == "筑基期"
    assert second.character_states["C1"].relations["C2"] == 5
    assert second.character_locations["C1"].current == "天剑宗"
    assert len(second.timeline) == 1
    await save_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=2,
        snapshot=second, user_id=USER_ID,
    )
    await sync_open_loops(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        actions=derive_loop_actions(changes2, 2),
    )

    # Chapter 3: payoff the loop.
    changes3 = parse_changes(
        _draft(
            [
                {"kind": "foreshadow_action", "foreshadow_id": "F1", "action": "payoff", "note": "钥匙现身"},
                {"kind": "secret_reveal", "secret_id": "S1", "known_by": ["C1"], "method": "亲见"},
            ]
        )
    )
    third = apply_changes(await load_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=2
    ), changes3, chapter_num=3)
    assert third.foreshadowing["F1"].status == "resolved"
    assert third.foreshadowing["F1"].payoff_chapter == 3
    assert third.secret_states["S1"].status == "revealed"
    await save_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=3,
        snapshot=third, user_id=USER_ID,
    )
    await sync_open_loops(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        actions=derive_loop_actions(changes3, 3),
    )

    persisted = await load_snapshot(
        store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, chapter_num=3
    )
    assert persisted.foreshadowing["F1"].status == "resolved"
    assert await active_foreshadows(store, workspace_id=WORKSPACE_ID, book_id=BOOK_ID) == []
    loop = await store.fetch_one("SELECT status, closed_chapter FROM open_loops WHERE code = 'F1'")
    assert loop["status"] == "resolved"
    assert loop["closed_chapter"] == 3


@pytest.mark.asyncio
async def test_jieba_hnsw_rrf_and_chapter_filter(seeded_book):
    store = get_store()
    embedder = MockEmbedding()

    chunks1 = await index_document(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        text="主角在雨夜寻找那把丢失的钥匙。钥匙藏在旧箱子里。", chapter_num=1,
    )
    chunks3 = await index_document(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=BOOK_ID, user_id=USER_ID,
        text="三年后，未来的钥匙在宝库深处发光，那是后文的伏笔。", chapter_num=3,
    )
    assert len(chunks1) == 1 and len(chunks3) == 1

    segmented = await store.fetch_one("SELECT content_segmented, tsv IS NOT NULL AS has_tsv FROM lore_chunks LIMIT 1")
    assert segmented["content_segmented"]
    assert segmented["has_tsv"] is True
    assert await store.fetch_one("SELECT format_type(a.atttypid,a.atttypmod) AS t FROM pg_attribute a WHERE a.attrelid='lore_chunks'::regclass AND a.attname='embedding'") == {"t": "vector(1024)"}
    assert await store.fetch_one(
        "SELECT COUNT(*) AS n FROM pg_indexes WHERE tablename='lore_chunks' "
        "AND indexname LIKE '%hnsw%'"
    ) == {"n": 1}

    before = await search(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=BOOK_ID,
        query="钥匙", max_chapter_num=2,
    )
    assert before and all(hit.chapter_num < 2 for hit in before)
    assert all(hit.rrf_score > 0 for hit in before)

    after = await search(
        store, embedder, workspace_id=WORKSPACE_ID, book_id=BOOK_ID,
        query="钥匙", max_chapter_num=4,
    )
    assert {hit.chapter_num for hit in after} == {1, 3}
    assert all(hit.fulltext_rank is not None or hit.vector_rank is not None for hit in after)


def test_token_budget_priority_truncation():
    huge_style = "风格设定。" * 20000
    outline = "本章细纲：主角推开旧箱子。"
    snapshot = FactSnapshot()
    loops = [{"code": "F1", "title": "钥匙"}]
    hits = []

    bundle = build_chapter_context(
        style_preset=huge_style,
        chapter_outline=outline,
        previous_snapshot=snapshot,
        active_loops=loops,
        rag_hits=hits,
        budget_tokens=200,
    )
    assert bundle.truncated is True
    assert bundle.total_tokens <= bundle.budget_tokens
    assert [section.name for section in bundle.sections] == ["风格预设"]
    assert len(bundle.render()) < len(huge_style)


def test_layer1_gates_and_layer2_sidecar():
    draft = (
        "张三推开门，他微微皱眉。不是巧合，而是一种冥冥之中的注定。"
        "而这一切，才刚刚开始。没人知道。"
    )
    result = run_local_gates(
        draft,
        known_entities={"C1"},
        dead_characters={"张三"},
        loose_entities=[],
        min_chars=10,
    )
    assert result.passed is False
    assert any(v["rule"] == "dead_character_return" for v in result.violations)

    hits = scan_deslop(draft)
    rules = {hit.rule for hit in hits}
    assert "not-is-comparison" in rules
    assert "trailer-ending" in rules
    assert {hit.severity for hit in hits} & {"review_required", "advisory"}

    verdict = parse_verdict(MockLLM().response)
    assert verdict.gate_passed is False
    assert verdict.warnings

    events = pytest_asyncio_run(run_sidecar(draft, "{}", llm=MockLLM()))
    assert [name for name, _ in events] == ["gate_warning", "deslop_diff"]
    assert set(name for name, _ in events) <= set(SSE_EVENTS)


def test_llm_style_changes_normalization():
    """Real LLM emitted `type` + free-form labels; ledger must not drop the commit."""
    raw = [
        {"type": "foreshadowing", "key": "LOOP-001", "change": "部分回收：无舌青铜铃机制揭示"},
        {"type": "item", "key": "无舌青铜铃", "change": "主角贴身携带"},
        {"type": "character_state", "key": "主角", "change": "左肩毒解，决意回峡"},
        {"type": "plot_node", "key": "内鬼三线索", "change": "毒箭配方与袖纹浮出"},
        {"type": "timeline", "key": "第42章当夜", "change": "三更将至"},
        {"type": "location_state", "key": "黑风峡腹地石洞", "change": "发现地宫残殿"},
        {"type": "未登记类型", "key": "X", "change": "兜底为剧情节点"},
    ]
    changes = parse_changes("正文……\n---CHANGES---\n" + json.dumps(raw, ensure_ascii=False))
    assert len(changes) == len(raw)
    kinds = {change.kind for change in changes}
    assert "foreshadow_action" in kinds
    assert "item_transfer" in kinds
    assert "character_state_change" in kinds

    snapshot = apply_changes(FactSnapshot(), changes, chapter_num=42)
    assert snapshot.foreshadowing["LOOP-001"].status == "open"
    assert snapshot.foreshadowing["LOOP-001"].note
    assert snapshot.item_states["无舌青铜铃"].holder == "主角"
    assert snapshot.character_states["主角"].psychological


def pytest_asyncio_run(coro):
    import asyncio

    return asyncio.run(coro)
