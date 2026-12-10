# Project Engineering Rules (AGENTS.md)

## 1. 技术栈红线（严禁擅自更改）
- Backend (`backend/`): Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + Alembic + ARQ (Redis) + LiteLLM + 官方 Python `mcp` SDK。
- Frontend (`frontend/`): React 18 + TypeScript + Vite (纯 SPA) + TailwindCSS + shadcn/ui + TipTap (ProseMirror) + Zustand + TanStack Query。严禁引入 Next.js 或任何 SSR 依赖。
- Database: PostgreSQL 16 + `pgvector`（严禁降级为 SQLite）。

## 2. 目录隔离规范
- 后端工具仅允许修改 `backend/`。
- 前端工具仅允许修改 `frontend/` 与 `evals/`。
- `contracts/` 与本文件为只读契约，严禁擅自修改。

## 3. 核心架构约束
- 多租户与乐观锁：所有业务表强制携带 `workspace_id`、`created_by`、`version`，更新必须校验乐观锁。
- 工作流真相源：`workflows` 表是状态机与 `step_artifacts` 断点续传的唯一真相源；Redis 仅做队列与 SSE 信号。
- 中文检索与向量：`lore_chunks` 必须先经 `jieba` 分词写入 `content_segmented`；向量维度固定 1024 维（BGE-M3）。
- 历史改写保护：修改已发布的历史章节时，异步重算本章 `lore_chunks` 并将后续 `fact_snapshots.is_dirty` 置为 `true`。
- 分层门禁与旁路并发：确定性规则本地执行；语义门禁 + 去 AI 味合并为单次 LLM 调用，旁路推送 SSE，严禁阻塞正文流。
- MCP 异步化：`create_book_outline`、`write_next_chapter` 必须异步返回 `workflow_id`，配合 `get_workflow_status` 轮询；短工具同步返回。
- SSE 事件契约：仅允许使用 `step_change`、`outline_delta`、`wait_confirm`、`draft_delta`、`gate_warning`、`deslop_diff`、`completed`、`error`。
