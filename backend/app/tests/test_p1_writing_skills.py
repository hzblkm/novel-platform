"""P1-5 writing_skill tests: parsing, Zip Slip/size guards, 3-slot mounting, priority lock, preview."""

from __future__ import annotations

import io
import json
import zipfile

import pytest

from app.core.deps import get_job_queue, get_store
from app.modules.pipeline.dag import LiteLLMChapterLLM, PipelineContext, rag_retrieve_node
from app.modules.pipeline.semantic import build_prompt
from app.modules.skills.injector import PRIORITY_LOCK_HEADER, render_skill_slot_block
from app.modules.skills.parser import MAX_SLOT_CHARS, MAX_UNCOMPRESSED_BYTES, MAX_UPLOAD_BYTES
from app.tests.conftest import USER_ID, WORKSPACE_ID


def _make_zip(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


# --- 1. Upload parsing (.md / .txt / .zip) & security guards ------------------


@pytest.mark.asyncio
async def test_upload_md_txt_zip_and_strip_binaries(client, headers):
    md_bytes = (
        "---\nname: 爽点章纲包\nslot: outline_rhythm\ndescription: 高密度三幕爽点\n---\n"
        "开篇 500 字抛危机，中段反打，章尾留钩子。"
    ).encode("utf-8")
    r_md = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("rhythm.md", md_bytes, "text/markdown")},
    )
    assert r_md.status_code == 201, r_md.text
    md_skill = r_md.json()
    assert md_skill["name"] == "爽点章纲包"
    assert md_skill["slot"] == "outline_rhythm"
    assert md_skill["source_format"] == "md"
    assert md_skill["token_estimate"] > 0

    r_txt = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("deslop_rules.txt", "禁用空洞总结腔与过度心理描写。".encode("utf-8"), "text/plain")},
    )
    assert r_txt.status_code == 201, r_txt.text
    assert r_txt.json()["slot"] == "deslop_polish"
    assert r_txt.json()["source_format"] == "txt"

    zip_bytes = _make_zip(
        {
            "pack/SKILL.md": "---\nname: 短句冷硬文风\nslot: prose_dialogue\n---\n对白短促，多动词少形容词。".encode("utf-8"),
            "pack/references/examples.md": "示例：他拔刀，门栓断成两截。".encode("utf-8"),
            "pack/assets/cover.png": b"\x89PNG\r\n\x1a\n\x00\x00binary",
        }
    )
    r_zip = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("style_pack.zip", zip_bytes, "application/zip")},
    )
    assert r_zip.status_code == 201, r_zip.text
    z = r_zip.json()
    assert z["name"] == "短句冷硬文风"
    assert z["slot"] == "prose_dialogue"
    assert z["source_format"] == "zip"
    assert z["metadata"]["primary_file"] == "pack/SKILL.md"
    assert "pack/references/examples.md" in z["references_text"]
    assert "pack/assets/cover.png" in z["metadata"]["skipped_binaries"]


@pytest.mark.asyncio
async def test_upload_security_rejects_zip_slip_bomb_oversize_and_binary(client, headers):
    # Zip Slip (../)
    slip_zip = _make_zip({"../escape.md": b"bad"})
    r_slip = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("slip.zip", slip_zip, "application/zip")},
    )
    assert r_slip.status_code == 400
    assert r_slip.json()["error"]["code"] == "ZIP_SLIP_DETECTED"

    # Absolute path in zip
    abs_zip = _make_zip({"/etc/passwd.md": b"bad"})
    r_abs = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("abs.zip", abs_zip, "application/zip")},
    )
    assert r_abs.status_code == 400
    assert r_abs.json()["error"]["code"] == "ZIP_SLIP_DETECTED"

    # Uncompressed zip bomb limit
    bomb_zip = _make_zip({"SKILL.md": b"a" * (MAX_UNCOMPRESSED_BYTES + 1024)})
    r_bomb = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("bomb.zip", bomb_zip, "application/zip")},
    )
    assert r_bomb.status_code == 400
    assert r_bomb.json()["error"]["code"] == "ZIP_BOMB_LIMIT"

    # Compressed upload oversize (> 2 MB)
    huge_md = b"x" * (MAX_UPLOAD_BYTES + 10)
    r_huge = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("huge.md", huge_md, "text/markdown")},
    )
    assert r_huge.status_code == 413

    # Binary disguised as .md
    r_bin = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        files={"file": ("fake.md", b"\x00\x01\x02binary", "text/markdown")},
    )
    assert r_bin.status_code == 400
    assert r_bin.json()["error"]["code"] == "SKILL_BINARY_REJECTED"


# --- 2. 3-slot binding, locked_entities isolation, delete detach --------------


@pytest.mark.asyncio
async def test_book_three_slot_mount_switch_and_delete_detaches(
    client, headers, seeded_book
):
    store = get_store()

    # Pre-lock an entity to guarantee mounting skills never touches locked_entities.
    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None
    lock_resp = await client.patch(
        f"/api/v1/books/{seeded_book}/entities/C1",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"locked": True, "label": "主角边界", "dimension": "character_states"},
    )
    assert lock_resp.status_code == 200
    book_ver = lock_resp.json()["version"]

    # Create one skill per slot
    created = {}
    for slot_name, fname, text in (
        ("outline_rhythm", "outline.md", "章纲：每 500 字一个转折"),
        ("prose_dialogue", "prose.md", "对白：短句为主，带潜台词"),
        ("deslop_polish", "deslop.md", "去AI味：删除空气仿佛凝固类套话"),
    ):
        resp = await client.post(
            "/api/v1/skills/upload",
            headers=headers,
            data={"slot": slot_name, "name": f"技能-{slot_name}"},
            files={"file": (fname, text.encode("utf-8"), "text/markdown")},
        )
        assert resp.status_code == 201, resp.text
        created[slot_name] = resp.json()

    # Mismatched slot must be rejected with 400
    mismatch = await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_ver)},
        json={"outline_rhythm": created["prose_dialogue"]["id"]},
    )
    assert mismatch.status_code == 400

    # Mount all 3 slots at once
    mount = await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_ver)},
        json={
            "outline_rhythm": created["outline_rhythm"]["id"],
            "prose_dialogue": created["prose_dialogue"]["id"],
            "deslop_polish": created["deslop_polish"]["id"],
        },
    )
    assert mount.status_code == 200, mount.text
    m_body = mount.json()
    assert m_body["slots"]["outline_rhythm"]["id"] == created["outline_rhythm"]["id"]
    assert m_body["slots"]["prose_dialogue"]["id"] == created["prose_dialogue"]["id"]
    assert m_body["slots"]["deslop_polish"]["id"] == created["deslop_polish"]["id"]

    # Stale If-Match must return 409
    stale = await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_ver)},
        json={"outline_rhythm": None},
    )
    assert stale.status_code == 409

    # Verify locked_entities remained completely intact
    locks_resp = await client.get(f"/api/v1/books/{seeded_book}/entities/locks", headers=headers)
    assert locks_resp.status_code == 200
    assert "C1" in locks_resp.json()["locked_entities"]

    # Deleting a mounted skill cleanly detaches it from the book
    del_resp = await client.delete(
        f"/api/v1/skills/{created['deslop_polish']['id']}", headers=headers
    )
    assert del_resp.status_code == 200
    assert del_resp.json()["detached_books"] == 1

    after = await client.get(f"/api/v1/books/{seeded_book}/skills", headers=headers)
    assert after.status_code == 200
    assert after.json()["slots"]["deslop_polish"] is None
    assert after.json()["slots"]["prose_dialogue"]["id"] == created["prose_dialogue"]["id"]


# --- 3. Pipeline injection order, priority lock & zero regression -------------


@pytest.mark.asyncio
async def test_pipeline_zero_regression_unmounted_and_priority_lock_mounted(
    client, headers, seeded_book
):
    store = get_store()
    queue = get_job_queue()
    wf_row = {"id": "wf-1", "workspace_id": WORKSPACE_ID, "created_by": USER_ID, "book_id": seeded_book, "chapter_num": 1}
    ctx_plain = PipelineContext(store=store, queue=queue, workflow=wf_row, artifacts={"style_preset": "爽点优先"})
    await rag_retrieve_node(ctx_plain)
    assert "writing_skill_slices" not in ctx_plain.artifacts

    llm = LiteLLMChapterLLM()
    plain_outline_msgs = llm._outline_messages(ctx_plain)
    plain_draft_msgs = llm._draft_messages(ctx_plain)
    plain_sidecar_msgs = build_prompt("测试正文", "硬约束：主角不能死")
    assert "挂载写手 Skill" not in json.dumps(plain_outline_msgs, ensure_ascii=False)
    assert "挂载写手 Skill" not in json.dumps(plain_draft_msgs, ensure_ascii=False)
    assert "挂载写手 Skill" not in json.dumps(plain_sidecar_msgs, ensure_ascii=False)

    # Mount an oversized skill to also verify token-budget truncation
    long_content = ("短句快节奏规则，强化现场动作细节。\n" * 400).encode("utf-8")
    r_up = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        data={"slot": "prose_dialogue", "name": "超长文风包"},
        files={"file": ("long.md", long_content, "text/markdown")},
    )
    assert r_up.status_code == 201
    skill_id = r_up.json()["id"]
    assert r_up.json()["is_truncated"] is True

    book_row = await store.fetch_one("SELECT version FROM books WHERE id = :id", {"id": seeded_book})
    assert book_row is not None
    await client.put(
        f"/api/v1/books/{seeded_book}/skills",
        headers={**headers, "If-Match": str(book_row["version"])},
        json={"prose_dialogue": skill_id},
    )

    ctx_mounted = PipelineContext(store=store, queue=queue, workflow=wf_row, artifacts={"style_preset": "爽点优先"})
    await rag_retrieve_node(ctx_mounted)
    prose_block = ctx_mounted.artifacts["writing_skill_slices"]["prose_dialogue"]
    assert PRIORITY_LOCK_HEADER in prose_block
    assert "已按 token 预算截断" in prose_block
    assert len(prose_block) < MAX_SLOT_CHARS + 400

    draft_msgs = llm._draft_messages(ctx_mounted)
    user_draft = draft_msgs[1]["content"]
    assert user_draft.index("【上下文记忆】") < user_draft.index("【挂载写手 Skill")

    sidecar_block = render_skill_slot_block(
        {"name": "精修包", "content": "少用抽象副词"}, slot="deslop_polish"
    )
    sidecar_msgs = build_prompt("正文", "快照摘要", deslop_skill_block=sidecar_block)
    sidecar_user = sidecar_msgs[1]["content"]
    assert sidecar_user.index("快照与伏笔") < sidecar_user.index("【挂载写手 Skill")
    assert PRIORITY_LOCK_HEADER in sidecar_user


# --- 4. Dry-run preview does not persist prose or ledger ----------------------


@pytest.mark.asyncio
async def test_skill_preview_is_strictly_read_only(client, headers, seeded_book):
    store = get_store()
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 1, '原章', '不可修改的原始正文。', 'published', true, 10, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, '{}'::jsonb, false, :uid)",
        {"ws": WORKSPACE_ID, "book": seeded_book, "uid": USER_ID},
    )
    r_up = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        data={"slot": "prose_dialogue", "name": "预览测试包"},
        files={"file": ("p.md", "对白凌厉".encode("utf-8"), "text/markdown")},
    )
    assert r_up.status_code == 201
    sid = r_up.json()["id"]

    p_resp = await client.post(
        f"/api/v1/books/{seeded_book}/skills/preview",
        headers=headers,
        json={"skill_id": sid, "slot": "prose_dialogue", "chapter_num": 1},
    )
    assert p_resp.status_code == 200, p_resp.text
    p_body = p_resp.json()
    assert p_body["persisted"] is False
    assert "预览测试包" in p_body["preview_text"]

    ch = await store.fetch_one(
        "SELECT content, version FROM chapters WHERE book_id = :b AND num = 1",
        {"b": seeded_book},
    )
    snap = await store.fetch_one(
        "SELECT facts, version FROM fact_snapshots WHERE book_id = :b AND chapter_num = 1",
        {"b": seeded_book},
    )
    assert ch is not None and ch["content"] == "不可修改的原始正文。" and int(ch["version"]) == 1
    assert snap is not None and int(snap["version"]) == 1


@pytest.mark.asyncio
async def test_skill_preview_forwards_workspace_byok_config(
    client, headers, seeded_book, monkeypatch
):
    from types import SimpleNamespace
    from app.core.security import encrypt_secret
    from app.modules.llm_gateway import gateway as gateway_mod
    from app.modules.skills import service as skills_service

    store = get_store()
    # Save workspace BYOK model/base_url + encrypted api_key
    byok_settings = {
        "byok": {
            "provider": "openai",
            "model": "openai/custom-preview-model",
            "base_url": "https://byok.example.com/v1",
        }
    }
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:s AS jsonb) WHERE id = :ws",
        {"s": json.dumps(byok_settings, ensure_ascii=False), "ws": WORKSPACE_ID},
    )
    ciphertext, nonce = encrypt_secret("sk-test-byok-123456")
    await store.execute(
        "INSERT INTO user_api_keys (workspace_id, user_id, provider, key_name, encrypted_key, nonce, is_active, created_by) "
        "VALUES (:ws, :uid, 'default', 'default', :enc, :nonce, true, :uid)",
        {"ws": WORKSPACE_ID, "uid": USER_ID, "enc": ciphertext, "nonce": nonce},
    )

    r_up = await client.post(
        "/api/v1/skills/upload",
        headers=headers,
        data={"slot": "prose_dialogue", "name": "BYOK透传包"},
        files={"file": ("b.md", "冷硬短句".encode("utf-8"), "text/markdown")},
    )
    assert r_up.status_code == 201
    sid = r_up.json()["id"]

    captured: dict = {}

    async def fake_complete(messages, **kwargs):
        captured["messages"] = messages
        captured.update(kwargs)
        return "试写结果：他推门而出，雨声骤急。"

    monkeypatch.setattr(
        skills_service,
        "get_settings",
        lambda: SimpleNamespace(llm_mock_mode=False),
    )
    monkeypatch.setattr(gateway_mod.gateway, "complete", fake_complete)

    p_resp = await client.post(
        f"/api/v1/books/{seeded_book}/skills/preview",
        headers=headers,
        json={"skill_id": sid, "slot": "prose_dialogue", "scene_prompt": "雨夜暗门"},
    )
    assert p_resp.status_code == 200, p_resp.text
    assert p_resp.json()["preview_text"] == "试写结果：他推门而出，雨声骤急。"
    assert p_resp.json()["persisted"] is False

    assert captured["model"] == "openai/custom-preview-model"
    assert captured["api_base"] == "https://byok.example.com/v1"
    assert captured["api_key"] == "sk-test-byok-123456"
    assert captured["workspace_id"] == WORKSPACE_ID
    assert captured["timeout"] == 60.0
    assert "reasoning_effort" not in captured
