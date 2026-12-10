"""ADR-003 module registry and the six-node chapter writing DAG.

PostgreSQL `workflows` is the only source of truth. Every node writes its
artifacts back to the row, so a restarted worker resumes from the persisted
checkpoint. Redis/ARQ only carries the trigger.
"""

import json
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Protocol

from app.core.config import get_settings
from app.core.deps import get_job_queue, get_store
from app.core.errors import ApiError
from app.core.tracing import trace_span
from app.modules.ledger.reducer import (
    apply_changes,
    derive_loop_actions,
    parse_changes,
)
from app.modules.ledger.service import (
    load_snapshot,
    save_snapshot,
    sync_open_loops,
)
from app.modules.pipeline.deslop import scan_deslop
from app.modules.pipeline.gates import run_local_gates
from app.modules.pipeline.semantic import MockLLM, run_sidecar
from app.modules.rag.context_budget import build_chapter_context
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document, search
from app.repositories.base import JobQueue, StateStore
from app.workflows.state_machine import (
    DAG_STEPS,
    TERMINAL_STATUSES,
    load_workflow,
    next_step,
    persist_progress,
)

NodeFn = Callable[["PipelineContext"], Awaitable[None]]


class ModuleRegistry:
    def __init__(self) -> None:
        self._nodes: dict[str, NodeFn] = {}

    def register(self, name: str, node: NodeFn | None = None):
        if node is not None:
            self._nodes[name] = node
            return node

        def decorate(fn: NodeFn) -> NodeFn:
            self._nodes[name] = fn
            return fn

        return decorate

    def get(self, name: str) -> NodeFn:
        if name not in self._nodes:
            raise ApiError(f"unknown DAG node: {name}", status_code=500)
        return self._nodes[name]

    def names(self) -> tuple[str, ...]:
        return tuple(self._nodes)


registry = ModuleRegistry()


@dataclass
class PipelineContext:
    store: StateStore
    queue: JobQueue
    workflow: dict[str, Any]
    artifacts: dict[str, Any]
    events: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    suspend: bool = False
    complete: bool = False

    @property
    def workflow_id(self) -> str:
        return str(self.workflow["id"])

    @property
    def workspace_id(self) -> str:
        return str(self.workflow["workspace_id"])

    @property
    def user_id(self) -> str:
        return str(self.workflow["created_by"])

    @property
    def book_id(self) -> str:
        return str(self.workflow["book_id"])

    @property
    def chapter_num(self) -> int:
        return int(self.workflow["chapter_num"])

    def emit(self, event: str, data: dict[str, Any]) -> None:
        settings = get_settings()
        if event not in settings.sse_events:
            raise ApiError(f"illegal SSE event: {event}", status_code=500)
        self.events.append((event, data))


class ChapterLLM(Protocol):
    async def outline(self, ctx: PipelineContext) -> str: ...

    async def draft(self, ctx: PipelineContext) -> str: ...


class MockChapterLLM:
    def __init__(self) -> None:
        self._settings = get_settings()

    async def outline(self, ctx: PipelineContext) -> str:
        return (
            f"本章细纲：第{ctx.chapter_num}章。主角推开旧箱子，发现一把钥匙。"
            "场景一：雨夜抵达；场景二：开箱；场景三：钥匙发光。"
        )

    async def draft(self, ctx: PipelineContext) -> str:
        changes = [
            {
                "kind": "foreshadow_action",
                "foreshadow_id": f"F{ctx.chapter_num}",
                "action": "setup",
                "tier": "T1",
                "note": "旧箱子里的钥匙",
            },
            {
                "kind": "character_state_change",
                "character_id": "C1",
                "realm": "筑基期",
                "added_abilities": ["御剑术"],
                "relations": {"C2": 3},
            },
            {
                "kind": "conflict_progress",
                "conflict_id": "K1",
                "status": "进行中",
                "progress_event": "钥匙现身",
            },
        ]
        return (
            f"第{ctx.chapter_num}章正文。雨夜里，主角推开了那只旧箱子，"
            "钥匙静静躺在箱中，像是在等他很久了。他伸手拿起钥匙，转身走入了夜色。\n"
            "---CHANGES---\n" + json.dumps(changes, ensure_ascii=False)
        )


class LiteLLMChapterLLM:
    async def outline(self, ctx: PipelineContext) -> str:
        from app.modules.llm_gateway.gateway import gateway

        return await gateway.complete(
            [
                {"role": "system", "content": "生成简短本章细纲，分场景列出。"},
                {"role": "user", "content": json.dumps(ctx.artifacts.get("context_summary", {}), ensure_ascii=False)},
            ],
            workspace_id=ctx.workspace_id,
            trace_name="dag.outline_gen",
        )

    async def draft(self, ctx: PipelineContext) -> str:
        from app.modules.llm_gateway.gateway import gateway

        return await gateway.complete(
            [
                {"role": "system", "content": "写网文章节正文，结尾必须输出 ---CHANGES--- 与 JSON 变更声明。"},
                {"role": "user", "content": ctx.artifacts.get("outline", "")},
            ],
            workspace_id=ctx.workspace_id,
            trace_name="dag.chapter_draft",
        )


def get_chapter_llm() -> ChapterLLM:
    return MockChapterLLM() if get_settings().llm_mock_mode else LiteLLMChapterLLM()


# --- six DAG nodes -----------------------------------------------------------


@registry.register("init")
async def init_node(ctx: PipelineContext) -> None:
    ctx.artifacts.setdefault("style_preset", "竖屏短段、直白情绪、爽点优先")
    ctx.artifacts.setdefault("retry_count", 0)


@registry.register("finalize")
async def finalize_node(ctx: PipelineContext) -> None:
    ctx.complete = True


@registry.register("rag_retrieve")
async def rag_retrieve_node(ctx: PipelineContext) -> None:
    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)
    previous = await load_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=max(0, ctx.chapter_num - 1),
    )
    from app.modules.ledger.service import active_foreshadows

    loops = await active_foreshadows(
        ctx.store, workspace_id=ctx.workspace_id, book_id=ctx.book_id
    )
    hits = await search(
        ctx.store,
        embedder,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        query=ctx.artifacts.get("hint") or "钥匙 伏笔",
        max_chapter_num=ctx.chapter_num,
    )
    bundle = build_chapter_context(
        style_preset=ctx.artifacts["style_preset"],
        chapter_outline="",
        previous_snapshot=previous,
        active_loops=loops,
        rag_hits=hits,
    )
    ctx.artifacts["context_summary"] = {
        "budget_tokens": bundle.budget_tokens,
        "total_tokens": bundle.total_tokens,
        "truncated": bundle.truncated,
        "rag_hits": len(hits),
        "active_loops": len(loops),
    }
    ctx.artifacts["rag_hits"] = [
        {"chunk_id": hit.chunk_id, "chapter_num": hit.chapter_num, "score": hit.rrf_score}
        for hit in hits
    ]


@registry.register("outline_gen")
async def outline_gen_node(ctx: PipelineContext) -> None:
    outline = await get_chapter_llm().outline(ctx)
    ctx.artifacts["outline"] = outline
    ctx.emit("outline_delta", {"workflow_id": ctx.workflow_id, "delta": outline})
    ctx.suspend = not bool(ctx.artifacts.get("auto_confirm"))


@registry.register("chapter_draft")
async def chapter_draft_node(ctx: PipelineContext) -> None:
    draft = await get_chapter_llm().draft(ctx)
    ctx.artifacts["draft"] = draft
    ctx.emit("draft_delta", {"workflow_id": ctx.workflow_id, "delta": draft})


@registry.register("hard_gates")
async def hard_gates_node(ctx: PipelineContext) -> None:
    draft = ctx.artifacts.get("draft", "")
    result = run_local_gates(draft, known_entities={"C1", "C2", "K1", "F1"}, min_chars=30)
    hits = scan_deslop(draft)
    ctx.artifacts["local_gates"] = {
        "passed": result.passed,
        "violations": result.violations,
        "change_count": result.change_count,
    }
    ctx.artifacts["deslop_hits"] = [hit.__dict__ for hit in hits]
    ctx.emit(
        "gate_warning",
        {"source": "local", "passed": result.passed, "warnings": result.violations},
    )


@registry.register("sidecar_semantic_deslop")
async def sidecar_node(ctx: PipelineContext) -> None:
    llm = MockLLM() if get_settings().llm_mock_mode else None
    events = await run_sidecar(
        ctx.artifacts.get("draft", ""),
        json.dumps(ctx.artifacts.get("context_summary", {}), ensure_ascii=False),
        llm=llm,
    )
    for event, data in events:
        ctx.emit(event, data)


@registry.register("ledger_commit")
async def ledger_commit_node(ctx: PipelineContext) -> None:
    draft = ctx.artifacts.get("draft", "")
    changes = parse_changes(draft)
    previous = await load_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=ctx.chapter_num - 1,
    )
    snapshot = apply_changes(previous, changes, chapter_num=ctx.chapter_num)
    await save_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=ctx.chapter_num,
        snapshot=snapshot,
        user_id=ctx.user_id,
    )
    await sync_open_loops(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        user_id=ctx.user_id,
        actions=derive_loop_actions(changes, ctx.chapter_num),
    )
    await ctx.store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, created_by) "
        "VALUES (:ws, :book, :num, :title, :content, 'published', true, :uid) "
        "ON CONFLICT (book_id, num) DO UPDATE SET "
        "content = EXCLUDED.content, status = 'published', is_published = true, "
        "version = chapters.version + 1, updated_at = now()",
        {
            "ws": ctx.workspace_id,
            "book": ctx.book_id,
            "num": ctx.chapter_num,
            "title": f"第{ctx.chapter_num}章",
            "content": draft,
            "uid": ctx.user_id,
        },
    )
    await ctx.queue.enqueue(
        "recompute_lore_chunks",
        {
            "workspace_id": ctx.workspace_id,
            "book_id": ctx.book_id,
            "user_id": ctx.user_id,
            "chapter_num": ctx.chapter_num,
            "text": draft,
        },
    )
    ctx.artifacts["committed_dimensions"] = len(snapshot.dimension_names)
    ctx.complete = True


# --- runner ------------------------------------------------------------------


async def run_workflow(workflow_id: str, workspace_id: str) -> dict[str, Any]:
    store = get_store()
    workflow = await load_workflow(store, workflow_id, workspace_id)
    emitted: list[tuple[str, dict[str, Any]]] = []

    while workflow["status"] not in TERMINAL_STATUSES:
        step = workflow["current_step"]
        if step == "completed":
            break
        node = registry.get("outline_gen" if step == "outline" else step)
        ctx = PipelineContext(
            store=store,
            queue=get_job_queue(),
            workflow=workflow,
            artifacts=dict(workflow["step_artifacts"]),
        )
        with trace_span("dag.node", node=step, workflow_id=workflow_id):
            await node(ctx)

        emitted.extend(ctx.events)
        ctx.artifacts["stream_events"] = emitted
        status = "waiting_confirm" if ctx.suspend else "completed" if ctx.complete else "running"
        if ctx.suspend:
            pointer = "wait_confirm"
        elif ctx.complete:
            pointer = "completed"
        else:
            pointer = next_step(workflow["kind"], step) or "completed"
            if pointer == "wait_confirm":  # auto_confirm skips the confirmation gate
                pointer = next_step(workflow["kind"], pointer) or "completed"

        workflow = await persist_progress(
            store,
            workflow_id,
            workspace_id,
            int(workflow["version"]),
            status=status,
            current_step=pointer,
            artifacts=ctx.artifacts,
        )
        if status in {"waiting_confirm", "completed"}:
            break
    return workflow


async def recompute_lore_chunks(payload: dict[str, Any]) -> None:
    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)
    await index_document(
        get_store(),
        embedder,
        workspace_id=payload["workspace_id"],
        book_id=payload["book_id"],
        user_id=payload["user_id"],
        text=payload["text"],
        chapter_num=payload["chapter_num"],
    )


async def register_inline_handlers(queue: Any) -> None:
    queue.register("run_workflow", lambda payload: _run_workflow_handler(payload))
    queue.register("recompute_lore_chunks", recompute_lore_chunks)


async def _run_workflow_handler(payload: dict[str, Any]) -> None:
    await run_workflow(payload["workflow_id"], payload["workspace_id"])


def dag_steps() -> tuple[str, ...]:
    return DAG_STEPS
