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

    def add(self, rule: str, message: str, severity: str = "error") -> None:
        self.violations.append({"rule": rule, "message": message, "severity": severity})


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
) -> GateResult:
    known = known_entities or set()
    dead = dead_characters or set()
    loose = loose_entities or []
    result = GateResult(passed=True)

    if len(draft_text.strip()) < min_chars:
        result.add("min_length", f"draft is shorter than {min_chars} characters")

    # 协议校验：---CHANGES--- + JSON schema
    try:
        changes = parse_changes(draft_text)
    except Exception as exc:  # ChangeParseError and any validation error
        result.add("changes_protocol", str(exc))
        changes = []
    result.change_count = len(changes)

    # 已死角色复出拦截
    for character in dead:
        if character in draft_text or character in referenced_ids(changes):
            result.add("dead_character_return", f"dead character '{character}' appears in draft")

    # 未知实体突增检测（底账为空时降级为低优先级 warning，不阻塞门禁）
    unknown = referenced_ids(changes) - known
    if len(unknown) > max_unknown:
        severity = "warning" if not known else "error"
        result.add(
            "unknown_entity_spike",
            f"{len(unknown)} unregistered entities referenced (limit {max_unknown})",
            severity=severity,
        )
    if len(loose) > max_loose:
        result.add(
            "loose_entity_spike",
            f"{len(loose)} unnamed extras without CHANGES records (limit {max_loose})",
        )

    result.passed = not any(v.get("severity") == "error" for v in result.violations)
    return result
