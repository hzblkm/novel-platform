"""ADR-003 module registry and the six-node chapter writing DAG.

PostgreSQL `workflows` is the only source of truth. Every node writes its
artifacts back to the row, so a restarted worker resumes from the persisted
checkpoint. Redis/ARQ only carries the trigger.
"""

import asyncio
from collections.abc import AsyncIterator
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Protocol

from app.core.config import get_settings
from app.core.deps import get_job_queue, get_store
from app.core.errors import ApiError
from app.core.tracing import trace_span
from app.modules.ledger.archive import (
    filter_snapshot_for_context,
    load_archive_state,
    load_loops_for_context,
)
from app.modules.ledger.pending import load_locked_keys, persist_locked_violations
from app.modules.ledger.reducer import (
    LoopAction,
    apply_changes_with_guards,
    derive_loop_actions,
    parse_changes,
)
from app.modules.ledger.service import (
    load_snapshot,
    save_snapshot,
    sync_open_loops,
)
from app.modules.pipeline.continuity import persist_continuity_hits, scan_continuity
from app.modules.pipeline.deslop import (
    scan_cross_chapter_repetition,
    scan_deslop,
    scan_parallel_sentence_paragraphs,
    scan_profile_style_metrics,
)
from app.modules.pipeline.gates import run_local_gates
from app.modules.pipeline.semantic import MockLLM, run_sidecar
from app.modules.rag.context_budget import (
    build_chapter_context,
    format_secret_boundaries,
)
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document, search
from app.modules.skills.injector import render_skill_slot_block
from app.modules.skills.service import (
    load_book_writing_skills,
    resolve_effective_style_metrics,
)
from app.modules.skills.style_metrics import (
    StyleMetricsTarget,
    evaluate_style_drift,
    render_style_metrics_directive,
)
from app.modules.trend_profile.injector import (
    render_draft_slice,
    render_outline_slice,
    resolve_word_count_range,
)
from app.modules.trend_profile.lexicons import resolve_full_banned_phrases
from app.modules.trend_profile.service import load_book_active_profile
from app.repositories.base import JobQueue, StateStore
from app.workflows.state_machine import (
    DAG_STEPS,
    TERMINAL_STATUSES,
    capture_pre_write_snapshot,
    load_workflow,
    next_step,
    persist_progress,
)
from app.workflows.stream_bus import publish_stream_event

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
    flush_cb: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None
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

    async def emit_now(self, event: str, data: dict[str, Any]) -> None:
        settings = get_settings()
        if event not in settings.sse_events:
            raise ApiError(f"illegal SSE event: {event}", status_code=500)
        if self.flush_cb is not None:
            await self.flush_cb(event, data)
        else:
            self.events.append((event, data))


class ChapterLLM(Protocol):
    async def outline(self, ctx: PipelineContext) -> str: ...

    async def draft(self, ctx: PipelineContext) -> str: ...

    def stream_outline(self, ctx: PipelineContext) -> AsyncIterator[str]: ...

    def stream_draft(self, ctx: PipelineContext) -> AsyncIterator[str]: ...


class MockChapterLLM:
    def __init__(self) -> None:
        self._settings = get_settings()

    async def outline(self, ctx: PipelineContext) -> str:
        return (
            f"本章细纲：第{ctx.chapter_num}章。主角推开旧箱子，发现一把钥匙。"
            "场景一：雨夜抵达；场景二：开箱；场景三：钥匙发光。"
        )

    async def stream_outline(self, ctx: PipelineContext) -> AsyncIterator[str]:
        yield await self.outline(ctx)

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

    async def stream_draft(self, ctx: PipelineContext) -> AsyncIterator[str]:
        yield await self.draft(ctx)


class LiteLLMChapterLLM:
    def _outline_messages(self, ctx: PipelineContext) -> list[dict[str, str]]:
        context_prompt = ctx.artifacts.get("context_prompt") or ctx.artifacts.get("hint") or ""
        outline_slice = str(ctx.artifacts.get("profile_outline_slice") or "").strip()
        user_content = f"请为第 {ctx.chapter_num} 章生成细纲：\n\n{context_prompt}"
        if outline_slice:
            user_content += f"\n\n【风向与节拍契约（仅大纲阶段，优先级低于15维快照）】\n{outline_slice}"
        skill_slices = ctx.artifacts.get("writing_skill_slices")
        outline_skill = (
            str(skill_slices.get("outline_rhythm") or "").strip()
            if isinstance(skill_slices, dict)
            else ""
        )
        if outline_skill:
            user_content += f"\n\n{outline_skill}"
        return [
            {
                "role": "system",
                "content": (
                    "你是资深长篇中文网文责编与大纲师。请严格根据提供的作品背景、写作指令、"
                    "上章快照、未闭合伏笔与历史片段，直接生成本章 3-4 个分场景的紧凑细纲"
                    "（包含场景地点、核心冲突、伏笔呼应与章末钩子）。\n"
                    "格式要求：\n"
                    "1. 第一行单独输出建议章名：`【章名：4-8字网文钩子标题】`（不要带“第X章”前缀，不要空泛）；\n"
                    "2. 紧接着输出 3-4 个分场景细纲正文，不要反问；\n"
                    "3. 细纲末尾另起一段输出 `【章尾钩子候选】`，按以下 3 个不同方向各给 1 条≤45字的断章钩子：\n"
                    "   1. [新危机] ...\n"
                    "   2. [信息反转] ...\n"
                    "   3. [倒计时] ..."
                ),
            },
            {"role": "user", "content": user_content},
        ]

    def _draft_messages(self, ctx: PipelineContext) -> list[dict[str, str]]:
        context_prompt = ctx.artifacts.get("context_prompt") or ""
        approved_outline = ctx.artifacts.get("confirm_note") or ctx.artifacts.get("outline") or ""
        draft_slice = str(ctx.artifacts.get("profile_draft_slice") or "").strip()
        user_content = (
            f"【上下文记忆】\n{context_prompt}\n\n"
            f"【已确认的第 {ctx.chapter_num} 章细纲】\n{approved_outline}\n\n"
        )
        if draft_slice:
            user_content += (
                f"【文风与去AI味约束（仅正文阶段，优先级低于15维快照）】\n{draft_slice}\n\n"
            )
        skill_slices = ctx.artifacts.get("writing_skill_slices")
        prose_skill = (
            str(skill_slices.get("prose_dialogue") or "").strip()
            if isinstance(skill_slices, dict)
            else ""
        )
        if prose_skill:
            user_content += f"{prose_skill}\n\n"
        else:
            fallback_directive = str(ctx.artifacts.get("style_metrics_directive") or "").strip()
            if fallback_directive:
                user_content += f"{fallback_directive}\n\n"
        user_content += "请开始撰写本章正文："
        return [
            {
                "role": "system",
                "content": (
                    "你是顶尖中文长篇网文作家。请严格按照确认后的细纲与世界观快照撰写本章正文（约 1500-2500 字）：\n"
                    "1. 坚持五感具象与动作细节，严禁高频 AI 套话（如‘空气仿佛凝固’‘嘴角勾起弧度’‘命运齿轮’‘从某种意义上’等）；\n"
                    "2. 严守上章伤势、持有物与未闭合伏笔约束；\n"
                    "3. 正文结束后必须另起一行直接输出 `---CHANGES---`（不要用反引号或 ``` 代码块包裹标记），"
                    "紧接着输出合法 JSON 数组（若本章无状态变更则输出 `[]`）。\n"
                    "   - 每项必须使用字段 `kind`（不是 `type`），且只能取以下 13 类之一："
                    "character_state_change / conflict_progress / plot_node / foreshadow_action / "
                    "location_state_change / location_feature / faction_state_change / time_advance / character_move / "
                    "item_transfer / secret_reveal / oath_constraint_change / deadline_constraint_change；\n"
                    "   - 每章**务必**检查并输出以下 5 类核心维度（只要本章有推进就不得遗漏）：\n"
                    "     * time_advance：填 chapter_num/period/elapsed/event；\n"
                    "     * location_state_change：填当前场景地点 location_id 与 status/trigger_event；\n"
                    "     * character_state_change：填主角与核心配角 character_id、realm（境界实力）、psychological（伤势体能/心态）、key_event；\n"
                    "     * item_transfer：填核心持有物增减 item_id/holder/status；\n"
                    "     * plot_node：至少输出一条 node_id='chapter_end_state' 记录本章章末定格状态与悬念；\n"
                    "     * 以及本章新增/推进的 location_feature、character_move、foreshadow_action、secret_reveal、deadline_constraint_change；\n"
                    "   - 字段别名会被容错解析（target/character→character_id，location→location_id，item→item_id，"
                    "conflict→conflict_id，after/note→语义文本），但建议优先使用上面的标准字段名；\n"
                    "   - 严禁输出空占位对象，严禁对已 resolved/abandoned 的旧伏笔重复输出 setup 或 progress。"
                ),
            },
            {
                "role": "user",
                "content": user_content,
            },
        ]

    async def _resolve_route(self, ctx: PipelineContext, task_type: str) -> dict[str, Any]:
        from app.modules.llm_gateway.routing import (
            public_llm_meta,
            resolve_workspace_llm_config,
        )

        override_pid = ctx.artifacts.get("model_profile_id")
        resolved = await resolve_workspace_llm_config(
            ctx.store,
            workspace_id=ctx.workspace_id,
            user_id=ctx.user_id,
            task_type=task_type,
            override_profile_id=str(override_pid).strip() if override_pid else None,
        )
        ctx.artifacts[f"resolved_{task_type}_llm"] = public_llm_meta(resolved)
        return resolved

    async def outline(self, ctx: PipelineContext) -> str:
        from app.modules.llm_gateway.gateway import gateway

        route = await self._resolve_route(ctx, "outline_plan")
        return await gateway.complete(
            self._outline_messages(ctx),
            model=route["model"],
            api_key=route["api_key"],
            api_base=route["api_base"],
            timeout=150.0,
            workspace_id=ctx.workspace_id,
            trace_name="dag.outline_gen",
        )

    async def stream_outline(self, ctx: PipelineContext) -> AsyncIterator[str]:
        from app.modules.llm_gateway.gateway import gateway

        route = await self._resolve_route(ctx, "outline_plan")
        async for piece in gateway.stream_complete(
            self._outline_messages(ctx),
            model=route["model"],
            api_key=route["api_key"],
            api_base=route["api_base"],
            timeout=180.0,
            workspace_id=ctx.workspace_id,
            trace_name="dag.outline_gen",
        ):
            yield piece

    async def draft(self, ctx: PipelineContext) -> str:
        from app.modules.llm_gateway.gateway import gateway

        route = await self._resolve_route(ctx, "draft_bulk")
        return await gateway.complete(
            self._draft_messages(ctx),
            model=route["model"],
            api_key=route["api_key"],
            api_base=route["api_base"],
            timeout=180.0,
            workspace_id=ctx.workspace_id,
            trace_name="dag.chapter_draft",
        )

    async def stream_draft(self, ctx: PipelineContext) -> AsyncIterator[str]:
        from app.modules.llm_gateway.gateway import gateway

        route = await self._resolve_route(ctx, "draft_bulk")
        async for piece in gateway.stream_complete(
            self._draft_messages(ctx),
            model=route["model"],
            api_key=route["api_key"],
            api_base=route["api_base"],
            timeout=240.0,
            workspace_id=ctx.workspace_id,
            trace_name="dag.chapter_draft",
        ):
            yield piece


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

    archive_state = await load_archive_state(
        ctx.store, workspace_id=ctx.workspace_id, book_id=ctx.book_id
    )
    include_archived = bool(ctx.artifacts.get("include_archived", False))
    if archive_state.has_archive_filters and not include_archived:
        previous_for_ctx = filter_snapshot_for_context(
            previous, archive_state=archive_state
        )
        loops = await load_loops_for_context(
            ctx.store,
            workspace_id=ctx.workspace_id,
            book_id=ctx.book_id,
            archive_state=archive_state,
        )
    else:
        previous_for_ctx = previous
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
        include_archived=include_archived,
        exclude_chapter_ranges=archive_state.archived_chapter_ranges,
    )
    book_row = await ctx.store.fetch_one(
        "SELECT title, genre FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": ctx.book_id, "ws": ctx.workspace_id},
    )
    book_header = (
        f"作品：《{book_row['title']}》（题材：{book_row['genre'] or '长篇网文'}），当前撰写第 {ctx.chapter_num} 章"
        if book_row
        else f"当前撰写第 {ctx.chapter_num} 章"
    )
    hint = str(ctx.artifacts.get("hint") or "").strip()
    target_words: int | None = None
    raw_tw = ctx.artifacts.get("target_words")
    if isinstance(raw_tw, (int, float)) and raw_tw >= 500:
        target_words = int(raw_tw)
    else:
        tw_match = re.search(r"\[target_words:(\d+)\]", hint)
        if tw_match:
            target_words = int(tw_match.group(1))
            ctx.artifacts["target_words"] = target_words

    active_profile = await load_book_active_profile(
        ctx.store, workspace_id=ctx.workspace_id, book_id=ctx.book_id
    )
    if active_profile is not None:
        rhythm_dict = active_profile.pacing_contract.chapter_rhythm.model_dump()
        wc_min, wc_max = resolve_word_count_range(
            int(rhythm_dict["word_count_min"]),
            int(rhythm_dict["word_count_max"]),
            target_words,
        )
        rhythm_dict["word_count_min"] = wc_min
        rhythm_dict["word_count_max"] = wc_max
        ctx.artifacts["profile_outline_slice"] = render_outline_slice(
            active_profile, chapter_num=ctx.chapter_num, target_words=target_words
        )
        ctx.artifacts["profile_draft_slice"] = render_draft_slice(
            active_profile, chapter_num=ctx.chapter_num, target_words=target_words
        )
        ctx.artifacts["trend_profile_meta"] = {
            "profile_id": active_profile.profile_id,
            "version": active_profile.version,
            "platform_target": active_profile.platform_target,
            "banned_phrases_full_ref": active_profile.style_lexicon.banned_phrases_full_ref,
            "banned_phrases_top": list(active_profile.style_lexicon.banned_phrases_top),
            "chapter_rhythm": rhythm_dict,
        }
    else:
        ctx.artifacts.pop("profile_outline_slice", None)
        ctx.artifacts.pop("profile_draft_slice", None)
        ctx.artifacts.pop("trend_profile_meta", None)

    raw_skill_overrides = ctx.artifacts.get("skill_overrides")
    skill_overrides = (
        raw_skill_overrides if isinstance(raw_skill_overrides, dict) and raw_skill_overrides else None
    )
    mounted_skills = await load_book_writing_skills(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        skill_overrides=skill_overrides,
    )
    if mounted_skills:
        rendered_slices: dict[str, str] = {}
        for slot_name, skill_row in mounted_skills.items():
            block = render_skill_slot_block(skill_row, slot=slot_name)
            if block:
                rendered_slices[slot_name] = block
        if rendered_slices:
            ctx.artifacts["writing_skill_slices"] = rendered_slices
        else:
            ctx.artifacts.pop("writing_skill_slices", None)
    else:
        ctx.artifacts.pop("writing_skill_slices", None)

    eff_target, eff_source = await resolve_effective_style_metrics(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        mounted_skills=mounted_skills,
        active_profile=active_profile,
    )
    if eff_target is not None and not eff_target.is_empty():
        ctx.artifacts["style_metrics_target"] = eff_target.model_dump()
        ctx.artifacts["style_metrics_source"] = eff_source
        ctx.artifacts["style_metrics_directive"] = render_style_metrics_directive(
            eff_target, source_label=eff_source
        )
    else:
        ctx.artifacts.pop("style_metrics_target", None)
        ctx.artifacts.pop("style_metrics_source", None)
        ctx.artifacts.pop("style_metrics_directive", None)

    prev_tail = ""
    if ctx.chapter_num > 1:
        prev_ch = await ctx.store.fetch_one(
            "SELECT content FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
            {"ws": ctx.workspace_id, "book": ctx.book_id, "num": ctx.chapter_num - 1},
        )
        if prev_ch and prev_ch.get("content"):
            prev_tail = str(prev_ch["content"]).strip()[-550:]

    bundle = build_chapter_context(
        style_preset=ctx.artifacts["style_preset"],
        chapter_outline=f"{book_header}\n本章写作指令：{hint}" if hint else book_header,
        previous_snapshot=previous_for_ctx,
        active_loops=loops,
        rag_hits=hits,
        previous_tail=prev_tail,
    )
    ctx.artifacts["context_prompt"] = bundle.render()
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
    # Compact reviewer context (sidecar): only hard constraints + active loops
    # from the previous snapshot.  The full context_prompt stays out of the
    # semantic review call to keep it within its latency budget.
    sidecar_bits: list[str] = []
    if previous.world_hard_constraints:
        sidecar_bits.append(
            "硬约束：" + "；".join(c.rule for c in previous.world_hard_constraints[:10])
        )
    active = [
        f"{code}:{entry.note or ''}"
        for code, entry in previous.foreshadowing.items()
        if entry.status in {"open", "progressed"}
    ]
    if active:
        sidecar_bits.append("活跃伏笔：" + "；".join(active[:12]))
    if previous.character_states:
        sidecar_bits.append(
            "角色状态：" + "；".join(
                f"{cid}:{(s.key_event or s.psychological or '')[:40]}"
                for cid, s in list(previous.character_states.items())[:8]
            )
        )
    secret_boundary_hint = format_secret_boundaries(previous)
    if secret_boundary_hint:
        sidecar_bits.append(secret_boundary_hint[:450])
    ctx.artifacts["sidecar_snapshot_hint"] = "\n".join(sidecar_bits)


STREAM_FLUSH_CHARS = 6
STREAM_FLUSH_INTERVAL = 0.06
DB_STREAM_FLUSH_INTERVAL = 0.65
CHANGES_MARKER = "---CHANGES---"

_CHAPTER_TITLE_TAG_RE = re.compile(r"^\s*【\s*章名\s*[:：]\s*([^】\n]{2,18})\s*】\s*\n?", re.MULTILINE)
_GENERIC_TITLE_RE = re.compile(r"^(?:第\s*\d+\s*章|初章|未命名(?:章节)?|新章节)?$")


def _clean_chapter_title(raw: str) -> str:
    cleaned = re.sub(r"^\s*第\s*\d+\s*章[\s·:：\-—]*", "", raw.strip())
    cleaned = re.sub(r"[《》【】\[\]\"'“”‘’*#`]", "", cleaned).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if len(cleaned) > 12:
        cleaned = cleaned[:10].rstrip("，。！？、：；")
    return cleaned


def _extract_chapter_title(outline: str, draft_body: str, chapter_num: int) -> str:
    for source in (outline, draft_body):
        m = _CHAPTER_TITLE_TAG_RE.search(source or "")
        if m:
            candidate = _clean_chapter_title(m.group(1))
            if len(candidate) >= 2:
                return candidate
    # Fallback: match '第X章 标题' in first 3 lines of outline
    for line in (outline or "").splitlines()[:4]:
        m2 = re.match(r"^\s*(?:【[^】]*】)?\s*第\s*\d+\s*章[\s·:：\-—]+([^\n（(]{2,14})", line)
        if m2:
            candidate = _clean_chapter_title(m2.group(1))
            if len(candidate) >= 2:
                return candidate
    # Fallback: derive 4-8 char punchy hook from outline/draft first meaningful phrase
    for source in (outline, draft_body):
        for line in (source or "").splitlines():
            s = re.sub(r"^[#*\-\d.\s【】\[\]：:]+", "", line).strip()
            s = re.sub(r"^(?:本章细纲|场景[一二三四五1-5]|节拍\s*\d+|开篇|预设精细章纲)[^：:，。]*[：:]?", "", s).strip()
            if len(s) >= 4:
                clause = re.split(r"[，。！？；\n（(]", s)[0].strip()
                clause = _clean_chapter_title(clause)
                if 3 <= len(clause) <= 10:
                    return clause
                if len(clause) > 10:
                    return clause[:8]
    return f"第{chapter_num}章"


_HOOK_SECTION_RE = re.compile(r"\n*\s*【\s*章尾钩子候选\s*】[\s\S]*$", re.MULTILINE)
_HOOK_ITEM_RE = re.compile(
    r"(?:^|\n)\s*(?:\d+[.、\s]*)?[\[【]\s*(新危机|信息反转|倒计时)\s*[\]】]\s*[:：\-—]?\s*([^\n]{4,120})"
)


def _extract_hook_options(outline: str, chapter_num: int) -> tuple[str, list[dict[str, str]]]:
    """Parse 3 distinct chapter-ending cliffhanger hooks from outline, with deterministic fallback."""
    options_by_dir: dict[str, str] = {}
    for m in _HOOK_ITEM_RE.finditer(outline or ""):
        direction = m.group(1).strip()
        text = m.group(2).strip()
        if direction and text and direction not in options_by_dir:
            options_by_dir[direction] = text

    clean_outline = _HOOK_SECTION_RE.sub("", outline or "").strip()
    core_snippet = _extract_chapter_title(clean_outline, "", chapter_num)

    defaults = [
        ("新危机", "突发强敌逼近", f"本章刚稳住局面，更棘手的第三方强敌或幕后势力突然压境，逼主角即刻抉择（衔接「{core_snippet}」）。"),
        ("信息反转", "关键底牌/真相反转", f"原本以为尘埃落定的线索突然露出隐藏反面，揭示此前被忽略的致命信息差。"),
        ("倒计时", "死线压迫加速", f"核心时间死线骤然提前或触发新警报，留给主角筹谋的窗口被压缩到极限。"),
    ]
    hooks: list[dict[str, str]] = []
    for direction, title, fallback_text in defaults:
        hooks.append(
            {
                "direction": direction,
                "title": title,
                "text": options_by_dir.get(direction) or fallback_text,
            }
        )
    return clean_outline or (outline or "").strip(), hooks
def _is_generic_chapter_title(title: str | None, chapter_num: int) -> bool:
    t = (title or "").strip()
    if not t:
        return True
    if _GENERIC_TITLE_RE.match(t):
        return True
    return t in {f"第{chapter_num}章", f"第 {chapter_num} 章", "初章"}


def _render_beats_outline(
    title: str, beats: list[dict[str, Any]], chapter_num: int | None = None
) -> str:
    header_title = title.strip() or (f"第{chapter_num}章" if chapter_num else "本章")
    total_budget = sum(
        int(b.get("word_budget") or 0) for b in beats if isinstance(b, dict)
    )
    lines: list[str] = [
        f"【预设精细章纲 · {header_title}】"
        + (f"（建议正文字数预算：约 {total_budget} 字，共 {len(beats)} 步节拍）" if total_budget else f"（共 {len(beats)} 步节拍）")
    ]
    for idx, beat in enumerate(beats, start=1):
        if not isinstance(beat, dict):
            continue
        b_idx = int(beat.get("beat_index") or idx)
        b_type = str(beat.get("beat_type") or "beat")
        b_title = str(beat.get("title") or f"节拍 {b_idx}")
        b_budget = int(beat.get("word_budget") or 450)
        b_summary = str(beat.get("summary") or "").strip()
        b_detail = str(beat.get("detail") or "").strip()
        lines.append(f"\n### 节拍 {b_idx} [{b_type}] {b_title}（预算约 {b_budget} 字）")
        if b_summary:
            lines.append(f"- 节拍要点：{b_summary}")
        if b_detail:
            lines.append(f"- 细纲展开：{b_detail}")
    return "\n".join(lines).strip()


@registry.register("outline_gen")
async def outline_gen_node(ctx: PipelineContext) -> None:
    if ctx.workflow.get("kind", "write_next_chapter") != "create_book_outline":
        chapter_row = await ctx.store.fetch_one(
            "SELECT title, to_jsonb(chapters)->'beats' AS beats, "
            "COALESCE((to_jsonb(chapters)->>'outline_word_count')::int, 0) AS outline_word_count "
            "FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
            {"ws": ctx.workspace_id, "book": ctx.book_id, "num": ctx.chapter_num},
        )
        raw_beats = chapter_row.get("beats") if chapter_row is not None else None
        if isinstance(raw_beats, str):
            try:
                raw_beats = json.loads(raw_beats)
            except json.JSONDecodeError:
                raw_beats = None
        if isinstance(raw_beats, list) and len(raw_beats) > 0:
            rendered = _render_beats_outline(
                str((chapter_row or {}).get("title") or f"第{ctx.chapter_num}章"),
                raw_beats,
                chapter_num=ctx.chapter_num,
            )
            await ctx.emit_now("outline_delta", {"workflow_id": ctx.workflow_id, "delta": rendered})
            _, hook_options = _extract_hook_options(rendered, ctx.chapter_num)
            ctx.artifacts["outline"] = rendered
            ctx.artifacts["hook_options"] = hook_options
            ctx.artifacts["beats_injected"] = True
            ctx.artifacts["chapter_beats"] = raw_beats
            ctx.suspend = not bool(ctx.artifacts.get("auto_confirm"))
            return

    llm = get_chapter_llm()
    chunks: list[str] = []
    pending = ""
    last_flush = time.monotonic()

    async for piece in llm.stream_outline(ctx):
        if not piece:
            continue
        chunks.append(piece)
        pending += piece
        now = time.monotonic()
        if len(pending) >= STREAM_FLUSH_CHARS or (now - last_flush) >= STREAM_FLUSH_INTERVAL:
            await ctx.emit_now("outline_delta", {"workflow_id": ctx.workflow_id, "delta": pending})
            pending = ""
            last_flush = now

    if pending:
        await ctx.emit_now("outline_delta", {"workflow_id": ctx.workflow_id, "delta": pending})

    outline = "".join(chunks).strip()
    if not outline:
        raise ApiError("outline generation returned empty content", status_code=502)
    clean_outline, hook_options = _extract_hook_options(outline, ctx.chapter_num)
    ctx.artifacts["outline"] = clean_outline
    ctx.artifacts["hook_options"] = hook_options
    extracted_title = _extract_chapter_title(clean_outline, "", ctx.chapter_num)
    if not _is_generic_chapter_title(extracted_title, ctx.chapter_num):
        ctx.artifacts["chapter_title"] = extracted_title
    ctx.suspend = not bool(ctx.artifacts.get("auto_confirm"))


@registry.register("chapter_draft")
async def chapter_draft_node(ctx: PipelineContext) -> None:
    llm = get_chapter_llm()
    chunks: list[str] = []
    tail_buf = ""
    pending_emit = ""
    in_changes = False
    head_checked = False
    head_buf = ""
    paragraph_index = 0
    keep_tail = len(CHANGES_MARKER) + 12
    last_flush = time.monotonic()

    async def flush_emit(force: bool = False) -> None:
        nonlocal pending_emit, last_flush, paragraph_index
        if not pending_emit:
            return
        now = time.monotonic()
        if force or len(pending_emit) >= STREAM_FLUSH_CHARS or (now - last_flush) >= STREAM_FLUSH_INTERVAL:
            await ctx.emit_now(
                "draft_delta",
                {
                    "workflow_id": ctx.workflow_id,
                    "delta": pending_emit,
                    "paragraph_index": paragraph_index,
                },
            )
            paragraph_index += pending_emit.count("\n")
            pending_emit = ""
            last_flush = now

    async for piece in llm.stream_draft(ctx):
        if not piece:
            continue
        chunks.append(piece)
        if in_changes:
            continue
        if not head_checked:
            head_buf += piece
            if "\n" not in head_buf and len(head_buf) < 28:
                continue
            m_tag = _CHAPTER_TITLE_TAG_RE.match(head_buf)
            if m_tag:
                cand = _clean_chapter_title(m_tag.group(1))
                if len(cand) >= 2:
                    ctx.artifacts["chapter_title"] = cand
                piece = head_buf[m_tag.end() :]
            else:
                piece = head_buf
            head_buf = ""
            head_checked = True
            if not piece:
                continue

        tail_buf += piece
        marker_idx = tail_buf.find(CHANGES_MARKER)
        if marker_idx != -1:
            before_marker = tail_buf[:marker_idx].rstrip()
            if before_marker:
                pending_emit += before_marker
            await flush_emit(force=True)
            tail_buf = ""
            in_changes = True
            continue
        if len(tail_buf) > keep_tail:
            safe_part = tail_buf[:-keep_tail]
            tail_buf = tail_buf[-keep_tail:]
            pending_emit += safe_part
            await flush_emit(force=False)

    if not head_checked and head_buf:
        m_tag = _CHAPTER_TITLE_TAG_RE.match(head_buf)
        if m_tag:
            cand = _clean_chapter_title(m_tag.group(1))
            if len(cand) >= 2:
                ctx.artifacts["chapter_title"] = cand
            tail_buf = head_buf[m_tag.end() :] + tail_buf
        else:
            tail_buf = head_buf + tail_buf

    if not in_changes and tail_buf:
        marker_idx = tail_buf.find(CHANGES_MARKER)
        if marker_idx != -1:
            tail_buf = tail_buf[:marker_idx].rstrip()
        if tail_buf:
            pending_emit += tail_buf
    await flush_emit(force=True)

    draft = "".join(chunks).strip()
    if not draft:
        raise ApiError("chapter draft generation returned empty content", status_code=502)
    ctx.artifacts["draft"] = draft
    clean_body = _strip_clean_body(draft)
    ctx.artifacts["total_chars"] = len(clean_body)
    if not ctx.artifacts.get("chapter_title"):
        extracted_title = _extract_chapter_title(
            str(ctx.artifacts.get("outline") or ""), clean_body, ctx.chapter_num
        )
        if not _is_generic_chapter_title(extracted_title, ctx.chapter_num):
            ctx.artifacts["chapter_title"] = extracted_title


_MD_HR_LINE_RE = re.compile(r"^\s*(?:[-*_—=]{3,}|—{2,})\s*$")
_MD_SECTION_NUM_LINE_RE = re.compile(
    r"^\s*(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2})?\s*(?:[（(]?[一二三四五六七八九十\d]{1,2}[）)]|[一二三四五六七八九十]{1,2}[、.]|Part\s*\d+|Section\s*\d+)\s*(?:\*{1,2}|_{1,2})?\s*$",
    re.IGNORECASE,
)
_MD_HEADING_PREFIX_RE = re.compile(r"^\s*#{1,6}\s+")
_MD_BOLD_RE = re.compile(r"\*\*([^*\n]+?)\*\*|__([^_\n]+?)__")
_MD_ITALIC_RE = re.compile(r"(?<!\*)\*([^*\n]+?)\*(?!\*)")
_MD_INLINE_CODE_RE = re.compile(r"`([^`\n]+?)`")
_LEADING_CHAPTER_TITLE_BRACKET_RE = re.compile(r"^\s*【\s*第\s*\d+\s*章[^】\n]*】\s*\n+")


def sanitize_prose_markdown(text: str) -> str:
    """Hard deterministic post-processor removing horizontal rules, section numbers and raw Markdown."""
    normalized = (text or "").replace("\r\n", "\n")
    normalized = _LEADING_CHAPTER_TITLE_BRACKET_RE.sub("", normalized, count=1)
    cleaned_lines: list[str] = []
    for raw_line in normalized.splitlines():
        line = raw_line.strip()
        if not line:
            cleaned_lines.append("")
            continue
        if _MD_HR_LINE_RE.match(line):
            continue
        if _MD_SECTION_NUM_LINE_RE.match(line):
            continue
        line = _MD_HEADING_PREFIX_RE.sub("", line)
        line = _MD_BOLD_RE.sub(lambda m: m.group(1) or m.group(2) or "", line)
        line = _MD_ITALIC_RE.sub(r"\1", line)
        line = _MD_INLINE_CODE_RE.sub(r"\1", line)
        # Strip any leftover stray asterisks or hashes at line boundaries
        line = re.sub(r"^\s*[*#]+\s*|\s*[*#]+\s*$", "", line).strip()
        if line:
            cleaned_lines.append(line)
    joined = "\n".join(cleaned_lines)
    joined = re.sub(r"\n{3,}", "\n\n", joined)
    return joined.strip()


def _strip_clean_body(draft: str) -> str:
    body = draft.split(CHANGES_MARKER, 1)[0].rstrip()
    body = _CHAPTER_TITLE_TAG_RE.sub("", body, count=1).lstrip()
    # Strip trailing dangling markdown code fence or inline backtick placed before ---CHANGES---
    while body.endswith("```") or body.endswith("`"):
        body = body[:-3].rstrip() if body.endswith("```") else body[:-1].rstrip()
    return sanitize_prose_markdown(body)


@registry.register("hard_gates")
async def hard_gates_node(ctx: PipelineContext) -> None:
    draft = ctx.artifacts.get("draft", "")
    previous = await load_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=max(0, ctx.chapter_num - 1),
    )
    known_entities: set[str] = (
        set(previous.character_states)
        | set(previous.item_states)
        | set(previous.location_states)
        | set(previous.faction_states)
        | set(previous.foreshadowing)
        | set(previous.conflict_progress)
    )
    if known_entities:
        known_entities |= {"C1", "C2", "K1", "F1"}
    ws_row = await ctx.store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": ctx.workspace_id},
    )
    world_bible_empty = True
    if ws_row is not None:
        ws_settings = ws_row.get("settings")
        if isinstance(ws_settings, str):
            try:
                ws_settings = json.loads(ws_settings)
            except ValueError:
                ws_settings = {}
        if isinstance(ws_settings, dict):
            wb = (ws_settings.get("world_bibles") or {}).get(ctx.book_id)
            if isinstance(wb, dict) and (wb.get("hardConstraints") or str(wb.get("synopsis") or "").strip()):
                world_bible_empty = False
    result = run_local_gates(
        draft,
        known_entities=known_entities,
        min_chars=30,
        max_unknown=15,
        chapter_num=ctx.chapter_num,
        world_bible_empty=world_bible_empty,
    )
    clean_body = _strip_clean_body(draft)
    hits = list(scan_deslop(clean_body))
    hits.extend(scan_parallel_sentence_paragraphs(clean_body, ratio_threshold=0.6))
    local_warnings = list(result.violations)
    prev_snapshot = None
    if ctx.chapter_num > 1:
        try:
            prev_snapshot = await load_snapshot(
                ctx.store,
                workspace_id=ctx.workspace_id,
                book_id=ctx.book_id,
                chapter_num=ctx.chapter_num - 1,
            )
        except Exception:
            prev_snapshot = None
    continuity_hits = scan_continuity(clean_body, prev_snapshot)
    for ch_hit in continuity_hits:
        local_warnings.append(ch_hit.to_violation())
    if continuity_hits:
        saved_pending = await persist_continuity_hits(
            ctx.store,
            workspace_id=ctx.workspace_id,
            user_id=ctx.user_id,
            book_id=ctx.book_id,
            chapter_num=ctx.chapter_num,
            text=clean_body,
            hits=continuity_hits,
            source="continuity",
            workflow_id=ctx.workflow_id,
        )
        ctx.artifacts["pending_confirmation_ids"] = [
            *list(ctx.artifacts.get("pending_confirmation_ids") or []),
            *[str(r["id"]) for r in saved_pending],
        ]
    if ctx.chapter_num > 1:
        prev_rows = await ctx.store.fetch_all(
            "SELECT content FROM chapters WHERE workspace_id = :ws AND book_id = :book "
            "AND num >= :min_num AND num < :num ORDER BY num DESC LIMIT 3",
            {
                "ws": ctx.workspace_id,
                "book": ctx.book_id,
                "min_num": max(1, ctx.chapter_num - 3),
                "num": ctx.chapter_num,
            },
        )
        prev_texts = [str(r.get("content") or "") for r in prev_rows if r.get("content")]
        rep_hits = scan_cross_chapter_repetition(
            clean_body,
            prev_texts,
            ngram=12,
            extra_ignore_terms=list(known_entities),
        )
        hits.extend(rep_hits)
        for rh in rep_hits:
            local_warnings.append(
                {
                    "rule": rh.rule,
                    "message": rh.message,
                    "severity": "warning",
                    "scope": "paragraph",
                    "paragraph_index": rh.paragraph_index,
                    "snippet": rh.snippet,
                }
            )
    ctx.artifacts["style_dirty_flag"] = False
    ctx.artifacts["style_dirty_reason"] = ""

    profile_meta = ctx.artifacts.get("trend_profile_meta")
    if isinstance(profile_meta, dict):
        full_lex = resolve_full_banned_phrases(
            profile_meta.get("banned_phrases_full_ref"),
            profile_meta.get("banned_phrases_top"),
        )
        metrics = scan_profile_style_metrics(
            _strip_clean_body(draft),
            full_banned_phrases=full_lex,
            chapter_rhythm=profile_meta.get("chapter_rhythm") or {},
        )
        ctx.artifacts["profile_style_metrics"] = {
            "char_count": metrics.char_count,
            "paragraph_count": metrics.paragraph_count,
            "avg_paragraph_chars": metrics.avg_paragraph_chars,
            "dialogue_ratio": metrics.dialogue_ratio,
            "exposition_ratio": metrics.exposition_ratio,
            "banned_hit_count": metrics.banned_hit_count,
            "banned_hits": list(metrics.banned_hits),
            "should_mark_style_dirty": metrics.should_mark_style_dirty,
            "violations": list(metrics.violations),
        }
        if metrics.should_mark_style_dirty:
            ctx.artifacts["style_dirty_flag"] = True
            ctx.artifacts["style_dirty_reason"] = "；".join(metrics.violations[:3])
            local_warnings.extend(metrics.violations)

    # P1-7 pure-rule style_drift sidecar check (non-blocking, NEVER writes pending_confirmations)
    raw_sm_target = ctx.artifacts.get("style_metrics_target")
    sm_target = (
        StyleMetricsTarget.model_validate(raw_sm_target)
        if isinstance(raw_sm_target, dict)
        else None
    )
    sm_source = str(ctx.artifacts.get("style_metrics_source") or "")
    drift_report = evaluate_style_drift(
        clean_body, sm_target, source_label=sm_source
    )
    if drift_report is not None:
        ctx.artifacts["style_drift_report"] = drift_report
        if drift_report.get("warnings"):
            local_warnings.extend(drift_report["warnings"])
    else:
        ctx.artifacts.pop("style_drift_report", None)

    ctx.artifacts["local_gates"] = {
        "passed": result.passed,
        "violations": local_warnings,
        "change_count": result.change_count,
    }
    ctx.artifacts["deslop_hits"] = [hit.__dict__ for hit in hits]
    ctx.emit(
        "gate_warning",
        {"source": "local", "passed": result.passed, "warnings": local_warnings},
    )


def _build_sidecar_snapshot(ctx: PipelineContext) -> str:
    """Compact reviewer context: hard constraints + active loops + chapter meta."""
    parts: list[str] = []
    summary = ctx.artifacts.get("context_summary") or {}
    if summary:
        parts.append("活跃伏笔数：" + str(summary.get("active_loops", 0)))
    for line in (
        f"作品：{ctx.workflow.get('book_id')}",
        f"当前章节：第 {ctx.chapter_num} 章",
    ):
        parts.append(line)
    profile_meta = ctx.artifacts.get("trend_profile_meta")
    if isinstance(profile_meta, dict):
        plat = str(profile_meta.get("platform_target") or "")
        if plat == "fanqie":
            parts.append("平台审校焦点：番茄免费留存（前1500字冲突/情绪兑现/章尾钩子）")
        elif plat == "qidian":
            parts.append("平台审校焦点：起点付费长篇（伏笔呼应/战力与动机自洽）")
    # Pull only the world hard constraints / foreshadow summary when present in
    # the previous snapshot summary artifact, never the full context_prompt.
    snap_hint = ctx.artifacts.get("sidecar_snapshot_hint")
    if snap_hint:
        parts.append(str(snap_hint)[:1100])
    return "\n".join(parts)


@registry.register("sidecar_semantic_deslop")
async def sidecar_node(ctx: PipelineContext) -> None:
    import logging

    logger = logging.getLogger(__name__)
    settings = get_settings()
    llm = MockLLM() if settings.llm_mock_mode else None
    snapshot_ctx = _build_sidecar_snapshot(ctx)
    started = time.monotonic()
    # Outer timeout must exceed the single-call client timeout + one bounded
    # retry; otherwise wait_for always wins and the review is skipped.
    outer_timeout = settings.sidecar_timeout_seconds * (settings.sidecar_max_retries + 1) + 10.0
    skill_slices = ctx.artifacts.get("writing_skill_slices")
    deslop_skill_block = (
        str(skill_slices.get("deslop_polish") or "").strip()
        if isinstance(skill_slices, dict)
        else ""
    )
    try:
        events = await asyncio.wait_for(
            run_sidecar(
                ctx.artifacts.get("draft", ""),
                snapshot_ctx,
                llm=llm,
                deslop_skill_block=deslop_skill_block,
            ),
            timeout=outer_timeout,
        )
        elapsed_ms = (time.monotonic() - started) * 1000
        logger.info("sidecar node finished in %.0fms (outer_timeout=%.0fms)", elapsed_ms, outer_timeout * 1000)
        ctx.artifacts["sidecar_elapsed_ms"] = round(elapsed_ms)
        ctx.artifacts["sidecar_status"] = "ok"
        verdict_warnings: list[str] = []
        for event, data in events:
            ctx.emit(event, data)
            if event == "gate_warning":
                verdict_warnings.extend(data.get("warnings", []))
        ctx.artifacts["sidecar_warnings"] = verdict_warnings
        # A successful structured review always emits a positive gate event so
        # callers can distinguish "reviewed & passed" from "skipped".
        if not any(e == "gate_warning" for e, _ in events):
            ctx.emit("gate_warning", {"source": "sidecar", "passed": True, "warnings": []})
    except Exception as exc:
        elapsed_ms = (time.monotonic() - started) * 1000
        logger.warning("sidecar skipped after %.0fms: %s: %s", elapsed_ms, type(exc).__name__, exc)
        ctx.artifacts["sidecar_elapsed_ms"] = round(elapsed_ms)
        ctx.artifacts["sidecar_status"] = "skipped"
        ctx.emit(
            "gate_warning",
            {
                "source": "sidecar",
                "passed": True,
                "warnings": [f"旁路语义审校跳过（{type(exc).__name__}: {exc}）"],
            },
        )


@registry.register("ledger_commit")
async def ledger_commit_node(ctx: PipelineContext) -> None:
    if "pre_write_snapshot" not in ctx.artifacts:
        ctx.artifacts["pre_write_snapshot"] = await capture_pre_write_snapshot(
            ctx.store,
            workspace_id=ctx.workspace_id,
            book_id=ctx.book_id,
            chapter_num=ctx.chapter_num,
        )
    draft = ctx.artifacts.get("draft", "")
    changes = parse_changes(draft)
    previous = await load_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=ctx.chapter_num - 1,
    )
    locked_keys = await load_locked_keys(
        ctx.store, workspace_id=ctx.workspace_id, book_id=ctx.book_id
    )
    snapshot, locked_violations = apply_changes_with_guards(
        previous, changes, chapter_num=ctx.chapter_num, locked_keys=locked_keys
    )
    if locked_violations:
        saved_locked = await persist_locked_violations(
            ctx.store,
            workspace_id=ctx.workspace_id,
            user_id=ctx.user_id,
            book_id=ctx.book_id,
            chapter_num=ctx.chapter_num,
            source="continuity",
            violations=locked_violations,
            workflow_id=ctx.workflow_id,
        )
        ctx.artifacts["pending_confirmation_ids"] = [
            *list(ctx.artifacts.get("pending_confirmation_ids") or []),
            *[str(r["id"]) for r in saved_locked],
        ]
        ctx.emit(
            "gate_warning",
            {
                "source": "local",
                "passed": False,
                "warnings": [
                    {
                        "rule": "locked_violation",
                        "severity": "error",
                        "scope": "chapter",
                        "paragraph_index": -1,
                        "message": v.message,
                    }
                    for v in locked_violations
                ],
            },
        )
    clean_body = _strip_clean_body(draft)
    # Fallback: ensure chapter_end_state is never left blank after a real chapter commit
    if "chapter_end_state" not in snapshot.plot_nodes and clean_body:
        from app.modules.ledger.models import PlotNode

        non_empty_paras = [p.strip() for p in clean_body.splitlines() if p.strip()]
        tail_preview = (non_empty_paras[-1] if non_empty_paras else clean_body)[-120:]
        snapshot.plot_nodes["chapter_end_state"] = PlotNode(
            summary=tail_preview,
            storyline="主线",
        )
    await save_snapshot(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        chapter_num=ctx.chapter_num,
        snapshot=snapshot,
        user_id=ctx.user_id,
    )
    # Build loop actions with monotonic consistency between fact_snapshots and open_loops
    action_by_code: dict[str, LoopAction] = {}
    for act in derive_loop_actions(changes, ctx.chapter_num):
        snap_entry = snapshot.foreshadowing.get(act.code)
        if snap_entry is not None and snap_entry.status in {"resolved", "abandoned"} and act.status == "open":
            action_by_code[act.code] = LoopAction(
                code=act.code,
                title=snap_entry.note or act.title,
                status=snap_entry.status,
                chapter_num=snap_entry.payoff_chapter or ctx.chapter_num,
                tier=snap_entry.tier or act.tier,
            )
        else:
            action_by_code[act.code] = act
    for code, entry in snapshot.foreshadowing.items():
        if entry.status in {"resolved", "abandoned"} and code not in action_by_code:
            action_by_code[code] = LoopAction(
                code=code,
                title=entry.note or code,
                status=entry.status,
                chapter_num=entry.payoff_chapter or ctx.chapter_num,
                tier=entry.tier,
            )
    await sync_open_loops(
        ctx.store,
        workspace_id=ctx.workspace_id,
        book_id=ctx.book_id,
        user_id=ctx.user_id,
        actions=list(action_by_code.values()),
    )
    clean_body = _strip_clean_body(draft)
    word_count = len("".join(clean_body.split()))
    profile_meta = ctx.artifacts.get("trend_profile_meta") or {}
    applied_profile_version = (
        int(profile_meta["version"])
        if isinstance(profile_meta, dict) and profile_meta.get("version") is not None
        else None
    )
    style_dirty_flag = bool(ctx.artifacts.get("style_dirty_flag", False))
    style_dirty_reason = str(ctx.artifacts.get("style_dirty_reason") or "")
    existing_ch = await ctx.store.fetch_one(
        "SELECT title FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": ctx.workspace_id, "book": ctx.book_id, "num": ctx.chapter_num},
    )
    existing_title = str(existing_ch.get("title") or "").strip() if existing_ch else ""
    auto_title = str(ctx.artifacts.get("chapter_title") or "").strip()
    if not auto_title or _is_generic_chapter_title(auto_title, ctx.chapter_num):
        auto_title = _extract_chapter_title(
            str(ctx.artifacts.get("outline") or ""), clean_body, ctx.chapter_num
        )
    if existing_title and not _is_generic_chapter_title(existing_title, ctx.chapter_num):
        final_title = existing_title
    else:
        final_title = auto_title or f"第{ctx.chapter_num}章"
    ctx.artifacts["chapter_title"] = final_title
    await ctx.store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, style_dirty, style_dirty_reason, applied_profile_version, created_by) "
        "VALUES (:ws, :book, :num, :title, :content, 'published', true, :wc, :sdirty, :sreason, :applied_ver, :uid) "
        "ON CONFLICT (book_id, num) DO UPDATE SET "
        "title = CASE WHEN chapters.title = '' OR chapters.title = '初章' OR chapters.title ~ '^第\\s*[0-9]+\\s*章$' THEN EXCLUDED.title ELSE chapters.title END, "
        "content = EXCLUDED.content, status = 'published', is_published = true, word_count = EXCLUDED.word_count, "
        "style_dirty = EXCLUDED.style_dirty, style_dirty_reason = EXCLUDED.style_dirty_reason, "
        "applied_profile_version = EXCLUDED.applied_profile_version, "
        "version = chapters.version + 1, updated_at = now()",
        {
            "ws": ctx.workspace_id,
            "book": ctx.book_id,
            "num": ctx.chapter_num,
            "title": final_title,
            "content": clean_body,
            "wc": word_count,
            "sdirty": style_dirty_flag,
            "sreason": style_dirty_reason,
            "applied_ver": applied_profile_version,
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
            "text": clean_body,
        },
    )
    ctx.artifacts["committed_dimensions"] = len(snapshot.dimension_names)
    ctx.artifacts["ledger_committed"] = True
    ctx.artifacts["committed_chapter_num"] = ctx.chapter_num
    ctx.complete = True


# --- runner ------------------------------------------------------------------


async def run_workflow(workflow_id: str, workspace_id: str) -> dict[str, Any]:
    store = get_store()
    workflow = await load_workflow(store, workflow_id, workspace_id)
    emitted: list[tuple[str, dict[str, Any]]] = [
        (str(item[0]), dict(item[1]))
        for item in (workflow["step_artifacts"].get("stream_events") or [])
        if isinstance(item, (list, tuple)) and len(item) == 2
    ]

    while True:
        # Reload the source of truth every iteration so an external cancel or
        # retry cannot be overwritten by an in-flight node.
        workflow = await load_workflow(store, workflow_id, workspace_id)
        if workflow["status"] in TERMINAL_STATUSES or workflow["current_step"] == "completed":
            break
        step = workflow["current_step"]
        node = registry.get("outline_gen" if step == "outline" else step)
        artifacts = dict(workflow["step_artifacts"])

        last_db_flush = time.monotonic()

        async def _flush_stream_event(event: str, data: dict[str, Any]) -> None:
            nonlocal workflow, last_db_flush
            emitted.append((event, data))
            ev_index = len(emitted)
            artifacts["stream_events"] = emitted
            published = await publish_stream_event(
                workflow_id, event, data, event_index=ev_index
            )
            now = time.monotonic()
            # When Redis Pub/Sub is active, batch DB checkpoint writes to avoid
            # locking PostgreSQL on every 6-char token while keeping DB durable.
            if (not published) or (now - last_db_flush) >= DB_STREAM_FLUSH_INTERVAL:
                workflow = await persist_progress(
                    store,
                    workflow_id,
                    workspace_id,
                    int(workflow["version"]),
                    status="running",
                    current_step=step,
                    artifacts=artifacts,
                )
                last_db_flush = now

        ctx = PipelineContext(
            store=store,
            queue=get_job_queue(),
            workflow=workflow,
            artifacts=artifacts,
            flush_cb=_flush_stream_event,
        )
        try:
            with trace_span("dag.node", node=step, workflow_id=workflow_id):
                await node(ctx)
        except BaseException as exc:
            err_msg = f"[{step}] {type(exc).__name__}: {exc}"
            emitted.append(
                (
                    "error",
                    {
                        "workflow_id": workflow_id,
                        "code": f"{step.upper()}_ERROR",
                        "step": step,
                        "message": err_msg,
                    },
                )
            )
            artifacts["stream_events"] = emitted
            try:
                latest = await asyncio.shield(load_workflow(store, workflow_id, workspace_id))
                await asyncio.shield(
                    persist_progress(
                        store,
                        workflow_id,
                        workspace_id,
                        int(latest["version"]),
                        status="failed",
                        current_step=step,
                        artifacts=artifacts,
                        error=err_msg,
                    )
                )
                await asyncio.shield(
                    publish_stream_event(
                        workflow_id,
                        "error",
                        {
                            "workflow_id": workflow_id,
                            "code": f"{step.upper()}_ERROR",
                            "step": step,
                            "message": err_msg,
                        },
                    )
                )
            except Exception:
                pass
            raise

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
        await publish_stream_event(
            workflow_id,
            "wait_confirm" if status == "waiting_confirm" else "completed" if status == "completed" else "step_change",
            {"workflow_id": workflow_id, "status": status, "current_step": pointer},
        )
        if status in {"waiting_confirm", "completed"}:
            break
    return workflow


async def recompute_lore_chunks(payload: dict[str, Any]) -> None:
    store = get_store()
    workspace_id = payload["workspace_id"]
    book_id = payload["book_id"]
    chapter_num = int(payload["chapter_num"])
    text = payload.get("text")
    user_id = payload.get("user_id")

    if text is None or user_id is None:
        chapter = await store.fetch_one(
            "SELECT content, created_by FROM chapters "
            "WHERE workspace_id = :ws AND book_id = :book AND num = :num",
            {"ws": workspace_id, "book": book_id, "num": chapter_num},
        )
        if chapter is None:
            return
        text = text if text is not None else str(chapter["content"] or "")
        user_id = user_id or str(chapter["created_by"])

    # Remove stale chapter chunks before re-indexing (preserve uploaded lore docs).
    await store.execute(
        "DELETE FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND chapter_num = :num "
        "AND COALESCE(metadata->>'source', '') <> 'lore_doc'",
        {"ws": workspace_id, "book": book_id, "num": chapter_num},
    )
    if not str(text).strip():
        return

    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)
    await index_document(
        store,
        embedder,
        workspace_id=workspace_id,
        book_id=book_id,
        user_id=str(user_id),
        text=str(text),
        chapter_num=chapter_num,
    )


async def register_inline_handlers(queue: Any) -> None:
    queue.register("run_workflow", lambda payload: _run_workflow_handler(payload))
    queue.register("recompute_lore_chunks", recompute_lore_chunks)


async def _run_workflow_handler(payload: dict[str, Any]) -> None:
    await run_workflow(payload["workflow_id"], payload["workspace_id"])


def dag_steps() -> tuple[str, ...]:
    return DAG_STEPS
