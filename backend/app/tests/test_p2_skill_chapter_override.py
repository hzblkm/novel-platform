"""Unit tests for P2-12 chapter-only temporary writing_skill slot overrides."""

from __future__ import annotations

import json
import pytest

from app.core.errors import ApiError, NotFoundError
from app.modules.pipeline.dag import PipelineContext, rag_retrieve_node
from app.modules.skills.service import (
    load_book_writing_skills,
    resolve_effective_style_metrics,
)
from app.workflows.state_machine import create_workflow


def _make_override_store():
    book_slots = {
        "outline_rhythm": "00000000-0000-4000-8000-000000000011",
        "prose_dialogue": "00000000-0000-4000-8000-000000000012",
    }
    skills = {
        "00000000-0000-4000-8000-000000000011": {
            "id": "00000000-0000-4000-8000-000000000011",
            "workspace_id": "ws-1",
            "name": "全书默认章纲节奏",
            "slot": "outline_rhythm",
            "content": "默认章纲规则：每章保留悬念钩子。",
            "metadata": "{}",
        },
        "00000000-0000-4000-8000-000000000012": {
            "id": "00000000-0000-4000-8000-000000000012",
            "workspace_id": "ws-1",
            "name": "全书默认文风",
            "slot": "prose_dialogue",
            "content": "默认文风：中句均衡推进。",
            "metadata": json.dumps(
                {
                    "style_metrics": {
                        "dialogue_ratio_range": [0.20, 0.35],
                        "avg_sentence_len_range": [18.0, 28.0],
                    }
                },
                ensure_ascii=False,
            ),
        },
        "00000000-0000-4000-8000-000000000099": {
            "id": "00000000-0000-4000-8000-000000000099",
            "workspace_id": "ws-1",
            "name": "单章临时爆燃对话",
            "slot": "prose_dialogue",
            "content": "本章临时规则：短句高频交锋，台词占比拉高。",
            "metadata": json.dumps(
                {
                    "style_metrics": {
                        "dialogue_ratio_range": [0.45, 0.65],
                        "avg_sentence_len_range": [10.0, 16.0],
                    }
                },
                ensure_ascii=False,
            ),
        },
        "00000000-0000-4000-8000-000000000888": {
            "id": "00000000-0000-4000-8000-000000000888",
            "workspace_id": "ws-other",
            "name": "跨工作区隔离Skill",
            "slot": "prose_dialogue",
            "content": "禁止跨工作区访问。",
            "metadata": "{}",
        },
    }

    class _FakeStore:
        def __init__(self) -> None:
            self.book_updates: list[str] = []
            self.inserted_workflows: list[dict] = []

        async def execute(self, query: str, params=None):
            if "books" in query:
                self.book_updates.append(query)

        async def update_versioned(self, table: str, *args, **kwargs):
            if table == "books":
                self.book_updates.append("update_versioned:books")
            return True

        async def fetch_one(self, query: str, params=None):
            params = params or {}
            if "FROM books" in query:
                return {
                    "id": params.get("id", "book-1"),
                    "title": "测试作品",
                    "genre": "都市高武",
                    "description": "测试简介",
                    "version": 1,
                    "slots": json.dumps(book_slots, ensure_ascii=False),
                    "archived_entities": "{}",
                    "pinned_entities": "{}",
                    "locked_entities": "{}",
                }
            if "FROM writing_skills" in query:
                sid = str(params.get("id") or "")
                ws = str(params.get("ws") or "")
                row = skills.get(sid)
                if row and row["workspace_id"] == ws:
                    return row
                return None
            if "INSERT INTO workflows" in query:
                wf = {
                    "id": "wf-override-1",
                    "status": "pending",
                    "step_artifacts": params["artifacts"],
                }
                self.inserted_workflows.append(wf)
                return wf
            return None

        async def fetch_all(self, query: str, params=None):
            return []

    class _FakeQueue:
        async def enqueue(self, *args, **kwargs):
            return None

        async def publish(self, *args, **kwargs):
            return None

    return _FakeStore(), _FakeQueue(), book_slots


@pytest.mark.asyncio
async def test_skill_overrides_replace_and_disable_without_mutating_book_slots():
    store, _, orig_slots = _make_override_store()

    # 1) Without overrides: zero regression
    base = await load_book_writing_skills(store, workspace_id="ws-1", book_id="book-1")
    assert set(base.keys()) == {"outline_rhythm", "prose_dialogue"}
    assert base["prose_dialogue"]["name"] == "全书默认文风"

    # 2) With overrides: replace prose_dialogue + temporarily disable outline_rhythm (None)
    overridden = await load_book_writing_skills(
        store,
        workspace_id="ws-1",
        book_id="book-1",
        skill_overrides={
            "outline_rhythm": None,
            "prose_dialogue": "00000000-0000-4000-8000-000000000099",
        },
    )
    assert "outline_rhythm" not in overridden
    assert overridden["prose_dialogue"]["name"] == "单章临时爆燃对话"

    # 3) Book persistent slots in DB were NEVER modified
    assert store.book_updates == []
    after = await load_book_writing_skills(store, workspace_id="ws-1", book_id="book-1")
    assert after["outline_rhythm"]["id"] == orig_slots["outline_rhythm"]
    assert after["prose_dialogue"]["id"] == orig_slots["prose_dialogue"]


@pytest.mark.asyncio
async def test_skill_overrides_reject_invalid_slot_mismatch_and_cross_workspace():
    store, _, _ = _make_override_store()

    # Invalid slot name
    with pytest.raises(ApiError) as e1:
        await load_book_writing_skills(
            store,
            workspace_id="ws-1",
            book_id="book-1",
            skill_overrides={"illegal_slot": "00000000-0000-4000-8000-000000000099"},
        )
    assert e1.value.status_code == 400
    assert e1.value.code == "INVALID_SKILL_SLOT"

    # Slot mismatch (prose_dialogue skill placed into outline_rhythm slot)
    with pytest.raises(ApiError) as e2:
        await load_book_writing_skills(
            store,
            workspace_id="ws-1",
            book_id="book-1",
            skill_overrides={"outline_rhythm": "00000000-0000-4000-8000-000000000099"},
        )
    assert e2.value.status_code == 400
    assert e2.value.code == "SKILL_SLOT_MISMATCH"

    # Cross-workspace skill blocked with 404
    with pytest.raises(NotFoundError):
        await load_book_writing_skills(
            store,
            workspace_id="ws-1",
            book_id="book-1",
            skill_overrides={"prose_dialogue": "00000000-0000-4000-8000-000000000888"},
        )


@pytest.mark.asyncio
async def test_resolve_effective_style_metrics_and_dag_respect_chapter_override():
    store, queue, _ = _make_override_store()

    # Style metrics follow temporary prose_dialogue override
    target, src = await resolve_effective_style_metrics(
        store,
        workspace_id="ws-1",
        book_id="book-1",
        skill_overrides={"prose_dialogue": "00000000-0000-4000-8000-000000000099"},
    )
    assert target is not None
    assert target.dialogue_ratio_range == [0.45, 0.65]
    assert target.avg_sentence_len_range == [10.0, 16.0]
    assert "单章临时爆燃对话" in src

    # Temporarily disabling prose_dialogue (None) falls back cleanly to None (no profile bound)
    target_disabled, _ = await resolve_effective_style_metrics(
        store,
        workspace_id="ws-1",
        book_id="book-1",
        skill_overrides={"prose_dialogue": None},
    )
    assert target_disabled is None

    # create_workflow persists normalized skill_overrides into workflow step_artifacts
    wf = await create_workflow(
        store,  # type: ignore[arg-type]
        queue,  # type: ignore[arg-type]
        workspace_id="ws-1",
        user_id="u-1",
        book_id="book-1",
        chapter_num=5,
        skill_overrides={
            "outline_rhythm": None,
            "prose_dialogue": "00000000-0000-4000-8000-000000000099",
        },
    )
    wf_artifacts = json.loads(wf["step_artifacts"])
    assert wf_artifacts["skill_overrides"] == {
        "outline_rhythm": None,
        "prose_dialogue": "00000000-0000-4000-8000-000000000099",
    }

    # dag.rag_retrieve_node injects the temporary override and its style_metrics
    ctx = PipelineContext(
        store=store,  # type: ignore[arg-type]
        queue=queue,  # type: ignore[arg-type]
        workflow={
            "id": "wf-override-1",
            "workspace_id": "ws-1",
            "created_by": "u-1",
            "book_id": "book-1",
            "chapter_num": 5,
        },
        artifacts={
            "style_preset": "爽点优先",
            "skill_overrides": wf_artifacts["skill_overrides"],
        },
    )
    await rag_retrieve_node(ctx)
    slices = ctx.artifacts["writing_skill_slices"]
    assert "outline_rhythm" not in slices
    assert "单章临时爆燃对话" in slices["prose_dialogue"]
    assert ctx.artifacts["style_metrics_target"]["dialogue_ratio_range"] == [0.45, 0.65]
    assert "单章临时爆燃对话" in ctx.artifacts["style_metrics_source"]
    assert store.book_updates == []
