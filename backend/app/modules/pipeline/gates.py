"""Layer 1: local deterministic gates — zero LLM cost, millisecond latency."""

from dataclasses import dataclass, field
from typing import Any

from app.modules.ledger.reducer import Change, parse_changes

REVIEW_REQUIRED = "review_required"


@dataclass
class GateResult:
    passed: bool
    violations: list[dict[str, Any]] = field(default_factory=list)
    change_count: int = 0

    def add(
        self,
        rule: str,
        message: str,
        severity: str = "error",
        *,
        scope: str = "chapter",
        paragraph_index: int = -1,
        snippet: str = "",
    ) -> None:
        item: dict[str, Any] = {
            "rule": rule,
            "message": message,
            "severity": severity,
            "scope": scope,
            "paragraph_index": paragraph_index,
        }
        if snippet:
            item["snippet"] = snippet
        self.violations.append(item)


def referenced_ids(changes: list[Change]) -> set[str]:
    ids: set[str] = set()
    for change in changes:
        for key, value in change.model_dump().items():
            if key.endswith("_id") and isinstance(value, str):
                ids.add(value)
    return ids


def run_local_gates(
    draft_text: str,
    *,
    known_entities: set[str] | None = None,
    dead_characters: set[str] | None = None,
    loose_entities: list[str] | None = None,
    min_chars: int = 50,
    max_unknown: int = 15,
    max_loose: int = 3,
    chapter_num: int | None = None,
    world_bible_empty: bool = False,
    require_changes: bool = True,
) -> GateResult:
    known = known_entities or set()
    dead = dead_characters or set()
    loose = loose_entities or []
    result = GateResult(passed=True)

    if len(draft_text.strip()) < min_chars:
        result.add("min_length", f"draft is shorter than {min_chars} characters")

    # 协议校验：---CHANGES--- + JSON schema（纯正文人工重审可显式关闭）
    changes: list[Change] = []
    if require_changes or "---CHANGES---" in draft_text:
        try:
            changes = parse_changes(draft_text)
        except Exception as exc:  # ChangeParseError and any validation error
            result.add("changes_protocol", str(exc))
            changes = []
    result.change_count = len(changes)

    # 已死角色复出拦截
    for character in dead:
        if character in draft_text or character in referenced_ids(changes):
            result.add(
                "dead_character_return",
                f"dead character '{character}' appears in draft",
                scope="paragraph",
                snippet=character,
            )

    # 未知实体突增检测：世界观圣经为空或前 2 章开篇建档期放宽上限至 30 且降级为 warning；
    # 底账为空时保留原有 max_unknown 阈值但降级为 warning 不阻塞门禁。
    early_or_empty_bible = world_bible_empty or (chapter_num is not None and chapter_num <= 2)
    effective_max_unknown = max(max_unknown, 30) if early_or_empty_bible else max_unknown
    unknown = referenced_ids(changes) - known
    if len(unknown) > effective_max_unknown:
        severity = "warning" if (early_or_empty_bible or not known) else "error"
        result.add(
            "unknown_entity_spike",
            f"{len(unknown)} unregistered entities referenced (limit {effective_max_unknown})",
            severity=severity,
            scope="chapter",
            paragraph_index=-1,
        )
    if len(loose) > max_loose:
        result.add(
            "loose_entity_spike",
            f"{len(loose)} unnamed extras without CHANGES records (limit {max_loose})",
            scope="chapter",
            paragraph_index=-1,
        )

    result.passed = not any(v.get("severity") == "error" for v in result.violations)
    return result
