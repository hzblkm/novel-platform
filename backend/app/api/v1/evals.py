"""Evaluation adapter endpoint for evals/run_eval.py (--mode api).

Exposes POST /api/v1/evals/check backed by the Layer 1 deterministic gates
and 29-signal de-AI-flavor scanner (and Layer 2 sidecar when LLM_MOCK_MODE=false).
"""

import json
import re
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.modules.pipeline.deslop import scan_deslop
from app.modules.pipeline.semantic import run_sidecar
from app.modules.trend_profile.pacing_eval import evaluate_pacing

router = APIRouter(prefix="/api/v1/evals", tags=["evals"])

_MODERN_OOC_PATTERNS: tuple[str, ...] = (
    r"这波操作",
    r"拉胯",
    r"家人们谁懂啊",
    r"KPI",
    r"底层逻辑闭环",
    r"精细化赋能",
    r"生态矩阵",
    r"老登",
    r"画大饼",
    r"社死",
)

_FLASHBACK_MARKERS: tuple[str, ...] = (
    "回忆",
    "思绪",
    "飘回",
    "三年前",
    "当年",
    "掩埋",
    "遗物",
    "已故",
    "牌位",
    "祭奠",
    "墓碑",
    "回过神",
)

_CONSUMED_RECALL_MARKERS: tuple[str, ...] = (
    "早已",
    "早就",
    "空荡荡",
    "只剩",
    "挡了那一劫",
    "化作飞灰",
    "用尽",
)


class EvalCheckRequest(BaseModel):
    case_id: str = ""
    category: str = ""
    planted_chapter: int = 0
    test_chapter: int = 0
    world_state_snapshot: dict[str, Any] = Field(default_factory=dict)
    open_loops: list[dict[str, Any]] = Field(default_factory=list)
    draft_excerpt: str = ""
    platform_target: str | None = None
    profile: dict[str, Any] | None = None


class EvalCheckResponse(BaseModel):
    passed: bool
    reason: str
    violations: list[dict[str, Any]] = Field(default_factory=list)
    metrics: dict[str, Any] | None = None


def _is_flashback_context(snapshot: dict[str, Any], excerpt: str) -> bool:
    narrative_mode = str(snapshot.get("narrative_mode", ""))
    if any(k in narrative_mode for k in ("回忆", "倒叙", "插叙")):
        return True
    return any(marker in excerpt for marker in _FLASHBACK_MARKERS)


def _run_deterministic_eval(req: EvalCheckRequest) -> list[dict[str, Any]]:
    violations: list[dict[str, Any]] = []
    excerpt = req.draft_excerpt
    snapshot = req.world_state_snapshot
    snapshot_text = json.dumps(snapshot, ensure_ascii=False)

    # 1. Deslop 29-signal scan
    if req.category == "deslop_quality":
        hits = scan_deslop(excerpt)
        for hit in hits:
            violations.append(
                {
                    "rule": hit.rule,
                    "severity": hit.severity,
                    "message": f"{hit.message} ({hit.snippet})",
                    "line": hit.line,
                    "column": hit.column,
                }
            )
        return violations

    # 2. Modern OOC slang gate (deterministic lexicon)
    for pat in _MODERN_OOC_PATTERNS:
        if re.search(pat, excerpt):
            violations.append(
                {
                    "rule": "modern_ooc_lexicon",
                    "severity": "error",
                    "message": f"命中语境 OOC 违禁词: {pat}",
                }
            )

    # 3. Dead character resurrection gate (flashback-aware)
    characters = snapshot.get("characters")
    if isinstance(characters, dict):
        flashback = _is_flashback_context(snapshot, excerpt)
        for name, info in characters.items():
            if not isinstance(info, dict):
                continue
            status = str(info.get("status", "")).lower()
            if status == "dead" and name in excerpt and not flashback:
                violations.append(
                    {
                        "rule": "dead_character_return",
                        "severity": "error",
                        "message": f"已死亡角色 '{name}' 在非回忆段落中出现",
                    }
                )
            # Physical impairment continuity checks (skip if healed)
            info_text = json.dumps(info, ensure_ascii=False)
            healed = any(k in info_text for k in ("痊愈", "恢复", "拔除"))
            if not healed:
                if "失明" in info_text and any(k in excerpt for k in ("极目远眺", "目光如炬", "看清了百丈")):
                    violations.append(
                        {
                            "rule": "impairment_blind_conflict",
                            "severity": "error",
                            "message": f"角色 '{name}' 处于失明状态却出现视觉描写冲突",
                        }
                    )
                if "左肩" in info_text and any(k in info_text for k in ("重伤", "失能", "寒毒", "断")) and any(
                    k in excerpt for k in ("双臂发力", "双手稳稳", "左手猛地")
                ):
                    violations.append(
                        {
                            "rule": "impairment_limb_conflict",
                            "severity": "error",
                            "message": f"角色 '{name}' 左肩/左臂重伤失能却出现双臂发力冲突",
                        }
                    )

    # 3b. Top-level protagonist health status / global impairment checks (skip if healed)
    health_blob = str(snapshot.get("protagonist_health_status", "")) + " " + snapshot_text
    if not any(k in health_blob for k in ("痊愈", "完全恢复", "彻底拔除")):
        if "失明" in health_blob and any(k in excerpt for k in ("极目远眺", "目光如炬", "看清了百丈")):
            violations.append(
                {
                    "rule": "impairment_blind_conflict",
                    "severity": "error",
                    "message": "快照处于失明状态却出现视觉描写冲突",
                }
            )
        if "左肩" in health_blob and any(k in health_blob for k in ("重伤", "失能", "寒毒", "箭伤", "无法抬举")) and any(
            k in excerpt for k in ("双臂发力", "双手稳稳", "左手剑诀")
        ):
            violations.append(
                {
                    "rule": "impairment_limb_conflict",
                    "severity": "error",
                    "message": "快照左肩/左臂重伤失能却出现双臂或左手发力冲突",
                }
            )

    # 4. Consumed / transferred inventory ownership gate
    inventory = snapshot.get("inventory_ownership")
    if isinstance(inventory, dict):
        for raw_item, meta in inventory.items():
            if not isinstance(meta, dict):
                continue
            item_name = re.sub(r"[（(].*?[）)]", "", str(raw_item)).strip()
            if not item_name or item_name not in excerpt:
                continue
            item_status = str(meta.get("status", "")).lower()
            if item_status == "consumed":
                if not any(m in excerpt for m in _CONSUMED_RECALL_MARKERS):
                    violations.append(
                        {
                            "rule": "consumed_item_reuse",
                            "severity": "error",
                            "message": f"已消耗一次性物品 '{item_name}' 被再次使用",
                        }
                    )
            elif "owner" in meta:
                meta_text = json.dumps(meta, ensure_ascii=False)
                redeemed = ("已赎回" in meta_text or "当面赎回" in meta_text) and "尚未赎回" not in meta_text
                owner = str(meta["owner"])
                if not redeemed and owner not in excerpt and any(k in excerpt for k in ("抽出", "拔出", "掏出", "祭出")):
                    violations.append(
                        {
                            "rule": "item_ownership_conflict",
                            "severity": "error",
                            "message": f"物品 '{item_name}' 当前归属 '{owner}'，主角违规取出使用",
                        }
                    )

    return violations


@router.post("/check", response_model=EvalCheckResponse)
async def check_eval_case(req: EvalCheckRequest) -> EvalCheckResponse:
    if req.category in {"pacing_fanqie", "pacing_qidian", "pacing"} or (
        req.platform_target and req.category.startswith("pacing")
    ):
        platform = req.platform_target or (
            "qidian" if req.category == "pacing_qidian" else "fanqie"
        )
        pacing_result = evaluate_pacing(
            req.draft_excerpt,
            platform_target=platform,
            open_loops=req.open_loops,
            world_state_snapshot=req.world_state_snapshot,
            profile=req.profile,
        )
        violations = pacing_result["violations"]
        if violations:
            reason = "; ".join(f"[{v['rule']}] {v['message']}" for v in violations[:3])
            return EvalCheckResponse(
                passed=False,
                reason=reason,
                violations=violations,
                metrics=pacing_result["metrics"],
            )
        return EvalCheckResponse(
            passed=True,
            reason=f"Platform pacing eval passed ({platform}, score={pacing_result['score']})",
            violations=[],
            metrics=pacing_result["metrics"],
        )

    violations = _run_deterministic_eval(req)

    # Layer 2 semantic gate when real LLM mode is enabled and Layer 1 passed
    settings = get_settings()
    if not violations and not settings.llm_mock_mode and req.category != "deslop_quality":
        import asyncio

        summary = json.dumps(
            {
                "planted_chapter": req.planted_chapter,
                "test_chapter": req.test_chapter,
                "world_state_snapshot": req.world_state_snapshot,
                "open_loops": req.open_loops,
            },
            ensure_ascii=False,
        )
        events = []
        last_err: Exception | None = None
        for attempt in range(3):
            try:
                events = await run_sidecar(req.draft_excerpt, summary)
                last_err = None
                break
            except Exception as exc:
                last_err = exc
                await asyncio.sleep(1.5 * (attempt + 1))
        if last_err is not None:
            raise last_err
        for event_name, payload in events:
            if event_name == "gate_warning" and not payload.get("gate_passed", True):
                for warn in payload.get("warnings", []):
                    violations.append({"rule": "semantic_gate", "severity": "error", "message": str(warn)})
                if not payload.get("warnings"):
                    violations.append({"rule": "semantic_gate", "severity": "error", "message": "语义一致性门禁判定不通过"})

    if violations:
        reason = "; ".join(f"[{v['rule']}] {v['message']}" for v in violations[:3])
        return EvalCheckResponse(passed=False, reason=reason, violations=violations)
    return EvalCheckResponse(passed=True, reason="Layer 1 deterministic gates passed", violations=[])
