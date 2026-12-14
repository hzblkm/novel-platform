"""Live E2E verification script for the official MCP Streamable HTTP endpoint (/mcp).

Usage:
    cd backend
    uv run python scripts/verify_mcp_live.py --base-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.deps import get_store

DEFAULT_BOOK_ID = "00000000-0000-4000-8000-000000000001"
EXPECTED_TOOLS = {
    "query_lorebook",
    "get_world_state",
    "check_consistency_gates",
    "deslop_text",
    "create_book_outline",
    "write_next_chapter",
    "confirm_workflow",
    "get_workflow_status",
}


class McpHttpClient:
    def __init__(self, base_url: str, token: str) -> None:
        self.endpoint = base_url.rstrip("/") + "/mcp/"
        self.token = token
        self.session_id: str | None = None
        self._req_id = 0

    def _headers(self) -> dict[str, str]:
        hdrs = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self.session_id:
            hdrs["mcp-session-id"] = self.session_id
        return hdrs

    async def rpc(self, client: httpx.AsyncClient, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._req_id += 1
        payload: dict[str, Any] = {"jsonrpc": "2.0", "id": self._req_id, "method": method}
        if params is not None:
            payload["params"] = params
        resp = await client.post(self.endpoint, headers=self._headers(), json=payload, timeout=60.0)
        resp.raise_for_status()
        if "mcp-session-id" in resp.headers:
            self.session_id = resp.headers["mcp-session-id"]
        data = resp.json()
        if "error" in data:
            raise RuntimeError(f"MCP RPC error ({method}): {data['error']}")
        return data["result"]

    async def notify(self, client: httpx.AsyncClient, method: str) -> None:
        payload = {"jsonrpc": "2.0", "method": method}
        resp = await client.post(self.endpoint, headers=self._headers(), json=payload, timeout=30.0)
        if resp.status_code not in (200, 202, 204):
            resp.raise_for_status()

    async def call_tool(self, client: httpx.AsyncClient, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        result = await self.rpc(client, "tools/call", {"name": name, "arguments": arguments})
        if result.get("isError"):
            raise RuntimeError(f"MCP tool {name} returned isError=True: {result}")
        if "structuredContent" in result and result["structuredContent"] is not None:
            return dict(result["structuredContent"])
        content = result.get("content") or []
        if content and isinstance(content[0], dict) and "text" in content[0]:
            return json.loads(content[0]["text"])
        return result


async def verify_mcp_live(base_url: str, book_id: str, cleanup: bool = True) -> None:
    settings = get_settings()
    token = settings.mcp_dev_token
    mcp_client = McpHttpClient(base_url, token)

    async with httpx.AsyncClient() as client:
        # 1. Auth gate check: missing Bearer token -> 401
        unauth = await client.post(
            mcp_client.endpoint,
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
            headers={"Accept": "application/json, text/event-stream"},
            timeout=15.0,
        )
        assert unauth.status_code == 401, f"Expected 401 without token, got {unauth.status_code}"
        print("[1/6] Auth gate: 401 Unauthorized without Bearer token OK")

        # 2. Initialize + list_tools
        init_res = await mcp_client.rpc(
            client,
            "initialize",
            {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "novel-platform-verifier", "version": "1.0.0"},
            },
        )
        await mcp_client.notify(client, "notifications/initialized")
        tools_res = await mcp_client.rpc(client, "tools/list", {})
        tool_names = {t["name"] for t in tools_res.get("tools", [])}
        assert EXPECTED_TOOLS.issubset(tool_names), f"Missing tools: {EXPECTED_TOOLS - tool_names}"
        print(
            f"[2/6] MCP initialize ({init_res.get('serverInfo', {}).get('name')}) & tools/list: "
            f"{len(tool_names)} tools OK"
        )

        # 3. Four synchronous short tools
        lore = await mcp_client.call_tool(
            client, "query_lorebook", {"book_id": book_id, "query": "无舌青铜铃 黑风峡", "top_k": 5}
        )
        world = await mcp_client.call_tool(client, "get_world_state", {"book_id": book_id})
        gates = await mcp_client.call_tool(
            client,
            "check_consistency_gates",
            {
                "book_id": book_id,
                "draft_text": "林玄提剑踏入黑风峡，袖中无舌青铜铃轻震。\n---CHANGES---\n[]",
                "chapter_num": 43,
            },
        )
        deslop = await mcp_client.call_tool(
            client,
            "deslop_text",
            {"text": "空气仿佛凝固了，他嘴角勾起一抹弧度，深吸一口气，一切才刚刚开始。"},
        )
        assert isinstance(lore.get("chunks"), list)
        assert isinstance(world.get("facts"), list) and isinstance(world.get("open_loops"), list)
        assert "passed" in gates and "violations" in gates
        assert len(deslop.get("diff", [])) >= 2
        print(
            f"[3/6] 4 sync tools OK: lore_hits={len(lore['chunks'])}, "
            f"world_facts={len(world['facts'])}, open_loops={len(world['open_loops'])}, "
            f"gates_passed={gates['passed']}, deslop_hits={len(deslop['diff'])}"
        )

        # 4. Async tool 1: create_book_outline (returns workflow_id immediately)
        t0 = time.perf_counter()
        outline_wf = await mcp_client.call_tool(
            client,
            "create_book_outline",
            {"book_id": book_id, "premise": "MCP 联调测试大纲", "volume_count": 1, "chapter_count": 10},
        )
        outline_dt = (time.perf_counter() - t0) * 1000
        assert outline_wf.get("workflow_id") and outline_wf.get("status") == "pending"
        outline_status = await mcp_client.call_tool(
            client, "get_workflow_status", {"workflow_id": outline_wf["workflow_id"]}
        )
        print(
            f"[4/6] create_book_outline async OK ({outline_dt:.1f}ms): "
            f"workflow_id={outline_wf['workflow_id']}, status={outline_status['status']}"
        )

        # 5. Async tool 2: write_next_chapter(auto_confirm=True) -> poll get_workflow_status -> DB closure
        test_chapter_num = 99
        t1 = time.perf_counter()
        write_wf = await mcp_client.call_tool(
            client,
            "write_next_chapter",
            {
                "book_id": book_id,
                "chapter_num": test_chapter_num,
                "hint": "MCP 端到端联调测试：简短写一段主角在雨夜清点青铜铃的 300 字过渡章。",
                "auto_confirm": True,
            },
        )
        write_dt = (time.perf_counter() - t1) * 1000
        wf_id = write_wf["workflow_id"]
        assert wf_id and write_wf.get("status") == "pending"
        print(f"[5/6] write_next_chapter async enqueued ({write_dt:.1f}ms): workflow_id={wf_id}")

        deadline = time.monotonic() + 360.0
        final_status: dict[str, Any] = {}
        while time.monotonic() < deadline:
            final_status = await mcp_client.call_tool(
                client, "get_workflow_status", {"workflow_id": wf_id}
            )
            st = final_status.get("status")
            if st in {"completed", "failed", "cancelled"}:
                break
            await asyncio.sleep(3.0)

        assert final_status.get("status") == "completed", f"Workflow did not complete: {final_status}"
        assert final_status.get("progress", {}).get("committed_dimensions") == 15
        print(
            f"[6/6] MCP write_next_chapter completed! "
            f"committed_dimensions={final_status['progress']['committed_dimensions']}, "
            f"stream_events={final_status['progress']['stream_events']}"
        )

        # Verify PostgreSQL persistence for chapter 99
        store = get_store()
        ch_row = await store.fetch_one(
            "SELECT num, status, word_count FROM chapters WHERE book_id = :book AND num = :num",
            {"book": book_id, "num": test_chapter_num},
        )
        snap_row = await store.fetch_one(
            "SELECT chapter_num, is_dirty FROM fact_snapshots WHERE book_id = :book AND chapter_num = :num",
            {"book": book_id, "num": test_chapter_num},
        )
        assert ch_row is not None and ch_row["status"] == "published" and ch_row["word_count"] > 0
        assert snap_row is not None and snap_row["is_dirty"] is False
        print(
            f"[DB] Verified PostgreSQL persistence: chapter={ch_row['num']} "
            f"status={ch_row['status']} words={ch_row['word_count']} snapshot_dirty={snap_row['is_dirty']}"
        )

        if cleanup:
            await store.execute(
                "DELETE FROM chapters WHERE book_id = :book AND num = :num",
                {"book": book_id, "num": test_chapter_num},
            )
            await store.execute(
                "DELETE FROM fact_snapshots WHERE book_id = :book AND chapter_num = :num",
                {"book": book_id, "num": test_chapter_num},
            )
            await store.execute(
                "DELETE FROM lore_chunks WHERE book_id = :book AND chapter_num = :num",
                {"book": book_id, "num": test_chapter_num},
            )
            await store.execute(
                "DELETE FROM workflows WHERE id IN (:w1, :w2)",
                {"w1": outline_wf["workflow_id"], "w2": wf_id},
            )
            print("[CLEANUP] Removed temporary MCP verification chapter 99 & workflows")

        print("ALL_MCP_LIVE_CHECKS_PASSED")


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify live /mcp Streamable HTTP endpoint")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--book-id", default=DEFAULT_BOOK_ID)
    parser.add_argument("--no-cleanup", action="store_true")
    args = parser.parse_args()
    asyncio.run(verify_mcp_live(args.base_url, args.book_id, cleanup=not args.no_cleanup))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"MCP_VERIFY_FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
