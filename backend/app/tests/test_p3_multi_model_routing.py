"""Tests for P3 multi-model profiles, task routing priority, secret masking, and dag/batch_audit wiring."""

from __future__ import annotations

import json
import pytest

from app.core.errors import ApiError
from app.modules.llm_gateway.routing import (
    resolve_llm_config,
    sanitize_profiles_for_response,
)
from app.modules.pipeline.batch_audit import run_batch_deslop_audit
from app.modules.pipeline.dag import LiteLLMChapterLLM, PipelineContext


def test_resolve_llm_config_priority_and_aggregation_fallback():
    ws_settings = {
        "byok": {
            "model": "openai/default-byok-model",
            "base_url": "https://relay.example.invalid/v1",
        },
        "model_profiles": [
            {
                "id": "plan_gemini",
                "name": "策划档 · Gemini 4",
                "model": "openai/gemini-4-carbon",
                "base_url": None,
                "inherit_default": True,
            },
            {
                "id": "polish_claude",
                "name": "精修档 · Claude 5.5",
                "model": "anthropic/claude-5-5",
                "base_url": "https://claude-direct.example.invalid/v1",
                "inherit_default": False,
            },
        ],
        "task_routing": {
            "outline_plan": "plan_gemini",
            "draft_bulk": None,
            "polish_climax": "polish_claude",
        },
    }

    # 1) Inherit default BYOK base_url & api_key when profile leaves them blank
    r_plan = resolve_llm_config(
        ws_settings,
        "outline_plan",
        user_byok_key="sk-default-relay-key",
        profile_api_key=None,
    )
    assert r_plan["source"] == "task_routing"
    assert r_plan["profile_id"] == "plan_gemini"
    assert r_plan["model"] == "openai/gemini-4-carbon"
    assert r_plan["api_base"] == "https://relay.example.invalid/v1"
    assert r_plan["api_key"] == "sk-default-relay-key"
    assert r_plan["inherited_base_url"] is True
    assert r_plan["inherited_api_key"] is True

    # 2) Standalone profile overrides base_url & api_key
    r_polish = resolve_llm_config(
        ws_settings,
        "polish_climax",
        user_byok_key="sk-default-relay-key",
        profile_api_key="sk-standalone-claude-key",
    )
    assert r_polish["source"] == "task_routing"
    assert r_polish["model"] == "anthropic/claude-5-5"
    assert r_polish["api_base"] == "https://claude-direct.example.invalid/v1"
    assert r_polish["api_key"] == "sk-standalone-claude-key"
    assert r_polish["inherited_base_url"] is False
    assert r_polish["inherited_api_key"] is False

    # 3) Null task_routing falls back to default BYOK
    r_draft = resolve_llm_config(
        ws_settings,
        "draft_bulk",
        user_byok_key="sk-default-relay-key",
    )
    assert r_draft["source"] == "byok"
    assert r_draft["profile_id"] is None
    assert r_draft["model"] == "openai/default-byok-model"
    assert r_draft["api_base"] == "https://relay.example.invalid/v1"
    assert r_draft["api_key"] == "sk-default-relay-key"

    # 4) override_profile_id strictly wins over task_routing
    r_override = resolve_llm_config(
        ws_settings,
        "draft_bulk",
        override_profile_id="polish_claude",
        user_byok_key="sk-default-relay-key",
        profile_api_key="sk-standalone-claude-key",
    )
    assert r_override["source"] == "override"
    assert r_override["profile_id"] == "polish_claude"
    assert r_override["model"] == "anthropic/claude-5-5"

    # 5) Invalid override_profile_id raises 400
    with pytest.raises(ApiError) as exc:
        resolve_llm_config(ws_settings, "draft_bulk", override_profile_id="nonexistent")
    assert exc.value.status_code == 400
    assert exc.value.code == "INVALID_MODEL_PROFILE"

    # 6) Empty workspace settings falls back to env DEFAULT_LLM_*
    r_env = resolve_llm_config({}, "draft_bulk")
    assert r_env["source"] == "env"
    assert bool(r_env["model"])


def test_sanitize_profiles_never_leaks_plaintext_key():
    ws_settings = {
        "model_profiles": [
            {
                "id": "p1",
                "name": "独立档",
                "model": "openai/gpt-6",
                "base_url": "https://x.invalid/v1",
                "api_key": "sk-SUPER-SECRET-NEVER-LEAK",
                "masked_key": "sk-****LEAK",
                "inherit_default": False,
            }
        ]
    }
    sanitized = sanitize_profiles_for_response(ws_settings, active_key_providers={"profile:p1"})
    assert len(sanitized) == 1
    assert "api_key" not in sanitized[0]
    assert sanitized[0]["has_api_key"] is True
    assert sanitized[0]["masked_key"] == "sk-****LEAK"


@pytest.mark.asyncio
async def test_settings_model_routing_api_masks_and_preserves_key(client, headers, seeded_book):
    # Save 2 profiles (1 inheriting default, 1 standalone with secret key)
    secret = "sk-test-standalone-9876"
    save_resp = await client.put(
        "/api/v1/settings/model-routing",
        headers=headers,
        json={
            "model_profiles": [
                {
                    "id": "plan_gem",
                    "name": "策划档",
                    "model": "openai/gemini-4-carbon",
                    "inherit_default": True,
                },
                {
                    "id": "polish_cla",
                    "name": "精修档",
                    "model": "anthropic/claude-5-5",
                    "base_url": "https://claude.invalid/v1",
                    "api_key": secret,
                    "inherit_default": False,
                },
            ],
            "task_routing": {
                "outline_plan": "plan_gem",
                "draft_bulk": None,
                "polish_climax": "polish_cla",
            },
        },
    )
    assert save_resp.status_code == 200, save_resp.text
    raw_text = save_resp.text
    assert secret not in raw_text

    # GET must never leak plaintext key
    get_resp = await client.get("/api/v1/settings/model-routing", headers=headers)
    assert get_resp.status_code == 200
    assert secret not in get_resp.text
    data = get_resp.json()
    p_cla = next(p for p in data["model_profiles"] if p["id"] == "polish_cla")
    assert p_cla["has_api_key"] is True
    assert p_cla["masked_key"].endswith("9876")
    assert "api_key" not in p_cla

    # Second save with empty/masked api_key MUST preserve existing encrypted key
    save2 = await client.put(
        "/api/v1/settings/model-routing",
        headers=headers,
        json={
            "model_profiles": [
                {
                    "id": "plan_gem",
                    "name": "策划档",
                    "model": "openai/gemini-4-carbon",
                    "inherit_default": True,
                },
                {
                    "id": "polish_cla",
                    "name": "精修档（改名）",
                    "model": "anthropic/claude-5-5",
                    "base_url": "https://claude.invalid/v1",
                    "api_key": p_cla["masked_key"],
                    "inherit_default": False,
                },
            ],
            "task_routing": {
                "outline_plan": "plan_gem",
                "draft_bulk": None,
                "polish_climax": "polish_cla",
            },
        },
    )
    assert save2.status_code == 200
    p_cla2 = next(p for p in save2.json()["model_profiles"] if p["id"] == "polish_cla")
    assert p_cla2["has_api_key"] is True
    assert p_cla2["masked_key"].endswith("9876")
    assert secret not in save2.text


@pytest.mark.asyncio
async def test_dag_and_batch_audit_hit_task_routing_and_override(monkeypatch):
    from app.modules.llm_gateway import gateway as gw_mod

    calls: list[dict] = []

    async def _fake_complete(messages, **kwargs):
        calls.append(kwargs)
        return "ok"

    monkeypatch.setattr(gw_mod.gateway, "complete", _fake_complete)

    ws_settings = {
        "byok": {"model": "openai/default-model", "base_url": "https://relay.invalid/v1"},
        "model_profiles": [
            {"id": "p_outline", "name": "大纲档", "model": "openai/gemini-4-carbon", "inherit_default": True},
            {"id": "p_draft", "name": "初稿档", "model": "openai/deepseek-v4", "inherit_default": True},
            {"id": "p_polish", "name": "精修档", "model": "anthropic/claude-5-5", "inherit_default": True},
        ],
        "task_routing": {
            "outline_plan": "p_outline",
            "draft_bulk": "p_draft",
            "polish_climax": "p_polish",
        },
    }

    class _FakeStore:
        async def fetch_one(self, query, params=None):
            if "FROM workspaces" in query:
                return {"settings": json.dumps(ws_settings, ensure_ascii=False)}
            if "FROM books" in query:
                return {"id": "b1", "title": "测试书", "version": 1, "slots": "{}"}
            return None

        async def fetch_all(self, query, params=None):
            if "FROM chapters" in query:
                return [
                    {
                        "id": "c1",
                        "num": 1,
                        "title": "第1章",
                        "content": "空气仿佛凝固，他瞳孔一缩。",
                        "status": "draft",
                        "word_count": 12,
                        "version": 1,
                    }
                ]
            return []

    store = _FakeStore()
    ctx = PipelineContext(
        store=store,  # type: ignore[arg-type]
        queue=None,  # type: ignore[arg-type]
        workflow={"id": "w1", "workspace_id": "ws1", "created_by": "u1", "book_id": "b1", "chapter_num": 1},
        artifacts={"style_preset": "爽点优先", "context_bundle": ""},
    )

    llm = LiteLLMChapterLLM()
    await llm.outline(ctx)
    await llm.draft(ctx)
    assert calls[0]["model"] == "openai/gemini-4-carbon"
    assert calls[0]["api_base"] == "https://relay.invalid/v1"
    assert ctx.artifacts["resolved_outline_plan_llm"]["profile_id"] == "p_outline"

    assert calls[1]["model"] == "openai/deepseek-v4"
    assert ctx.artifacts["resolved_draft_bulk_llm"]["profile_id"] == "p_draft"

    # Override in DAG forces polish profile
    ctx.artifacts["model_profile_id"] = "p_polish"
    await llm.draft(ctx)
    assert calls[2]["model"] == "anthropic/claude-5-5"
    assert ctx.artifacts["resolved_draft_bulk_llm"]["source"] == "override"

    # batch_audit uses polish_climax by default and accepts override
    res = await run_batch_deslop_audit(
        store,  # type: ignore[arg-type]
        workspace_id="ws1",
        user_id="u1",
        book_id="b1",
        chapter_ids=["c1"],
        mode="scan_only",
    )
    assert res["resolved_llm"]["profile_id"] == "p_polish"
    assert res["resolved_llm"]["model"] == "anthropic/claude-5-5"

    res_ov = await run_batch_deslop_audit(
        store,  # type: ignore[arg-type]
        workspace_id="ws1",
        user_id="u1",
        book_id="b1",
        chapter_ids=["c1"],
        mode="scan_only",
        model_profile_id="p_outline",
    )
    assert res_ov["resolved_llm"]["profile_id"] == "p_outline"
    assert res_ov["resolved_llm"]["source"] == "override"
