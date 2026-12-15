"""v1.0.2 regression tests: sidecar bounded context and structured verdict."""

import json

from app.modules.pipeline.semantic import (
    MockLLM,
    build_prompt,
    parse_verdict,
    run_sidecar,
)


def test_build_prompt_is_bounded_and_drops_full_context():
    draft = "正文。" * 2000  # ~10k chars
    snapshot = "快照与伏笔。" * 2000
    messages = build_prompt(draft, snapshot)
    user = messages[-1]["content"]
    assert len(user) < 7000, "sidecar prompt must stay bounded"
    assert "本章正文" in user and "精简" in user


def test_run_sidecar_returns_structured_verdict_without_timeout():
    verdict = {
        "gate_passed": True,
        "warnings": [],
        "deslop_diff": [{"before": "空气仿佛凝固", "after": "他没动", "reason": "AI腔"}],
    }
    events = __import__("asyncio").run(
        run_sidecar("本章正文内容。", "活跃伏笔：F4 open", llm=MockLLM(json.dumps(verdict, ensure_ascii=False)))
    )
    assert any(e == "deslop_diff" for e, _ in events)
    assert not any(
        e == "gate_warning" and "TimeoutError" in str(d) for e, d in events
    )


def test_parse_verdict_strict():
    parsed = parse_verdict(
        '```json\n{"gate_passed": true, "warnings": [], "deslop_diff": []}\n```'
    )
    assert parsed.gate_passed is True
    assert parsed.warnings == []
