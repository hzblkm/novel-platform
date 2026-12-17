# Project Handoff Guide (HANDOFF.md)

> **项目**：墨衡 Novel Platform（长篇网文 AI 写作平台）  
> **仓库路径**：`D:\workspace\novel-platform`  
> **当前基线**：`main` 分支（最新里程碑标签：`v1.0.2`，前序标签：`v0.1.0-ma`、`v1.0.0-mvp`、`v1.0.1`）  
> **面向对象**：接手本项目的后续开发者或 AI Agent（如 Orca）

---

## 1. 必读只读契约（动手前请先阅读）

修改任何代码前，请先完整阅读以下文件并严格遵守其约束：

1. [`AGENTS.md`](./AGENTS.md) — 技术栈红线、目录隔离规范、核心架构约束
2. [`contracts/schema.sql`](./contracts/schema.sql) — PostgreSQL 16 + `pgvector`（1024 维）关系与向量表结构
3. [`contracts/openapi.yaml`](./contracts/openapi.yaml) — 19 个 REST / SSE 接口契约
4. [`contracts/mcp_schema.json`](./contracts/mcp_schema.json) — 8 个官方 MCP 工具契约

---

## 2. 当前项目状态与已验收里程碑

### 后端 (`backend/`)
- **技术栈**：Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + Alembic + ARQ (Redis) + LiteLLM + 官方 Python `mcp` SDK
- **核心能力**：
  - 6 节点可断点续传写作 DAG（`rag_retrieve → outline_gen → wait_confirm → chapter_draft → hard_gates → sidecar_semantic_deslop → ledger_commit`），`workflows.step_artifacts` 为唯一真相源；
  - 15 维 `fact_snapshots` 确定性归约器（[`backend/app/modules/ledger/reducer.py`](./backend/app/modules/ledger/reducer.py)），已内置代码围栏容错、伏笔单调防回退、空壳 `location_features` 过滤与 `conflict_progress` 状态字面量过滤；
  - RRF 混合检索（`jieba` 分词 GIN `tsv` + BGE-M3 1024 维 HNSW），实测千万字语料 P95 `132.17ms`；内置 Embedding `429` 指数退避重试（`2s/4s/8s`）与纯全文检索自动降级；
  - 全量业务 REST API（作品/世界观/章节 CRUD、15 维快照与 `open_loops` 校准、`If-Match` 409 乐观锁、历史章节改写标脏与异步重算 `lore_chunks`、Lore 资料切块入库、BYOK AES-256-GCM 加密与脱敏掩码）；
  - 官方 Streamable HTTP MCP Server（挂载 `/mcp/`，8 个工具含 `confirm_workflow`，Bearer Token 鉴权）。
- **测试状态**：`uv run pytest -q` → **47 passed**（测试夹具自动隔离至独立 `novel_test` 数据库，绝不清空本地开发库 `novel_db`）。

### 前端 (`frontend/`)
- **技术栈**：React 18 + TypeScript + Vite SPA + TailwindCSS + shadcn/ui + TipTap (ProseMirror) + Zustand + TanStack Query
- **状态**：`VITE_USE_MOCK=false`（LIVE 模式）已全量直连后端 REST/SSE，无残留 Mock；支持 F5 刷新回显、真流式打字机写入、零光标跳动审校替换、真实 409 冲突弹窗与历史改写标脏预警；`npm --prefix frontend run build` 0 错误通过。

### 容器与评测 (`docker-compose.yml` / `evals/`)
- **生产打包**：[`backend/Dockerfile`](./backend/Dockerfile)（多阶段 `uv` 构建，单镜像支持 `api` 与 `worker`）+ [`docker-compose.yml`](./docker-compose.yml)（含 `postgres`、`redis`、`minio`、`api`、`worker` 及完整健康检查）。
- **评测基准**：100 条一致性评测集实测真实 LLM 综合准确率 `97.0%`（报告见 [`evals/report.md`](./evals/report.md)），千万字 HNSW 压测报告见 [`evals/hnsw_report.md`](./evals/hnsw_report.md)。

### 本地实测数据 (`novel_db`)
- 测试作品《问道沧溟》（`book_id` & `workspace_id`: `00000000-0000-4000-8000-000000000001`）已完成第 42–45 章真机连载、15 维快照归约与底账校准。

---

## 3. 常用开发、测试与部署命令（PowerShell）

### 环境准备
- 根目录 `.env` 已被 `.gitignore` 忽略（严禁提交）；新机器部署请复制 [`.env.example`](./.env.example) 为 `.env` 并填入真实的 `DEFAULT_LLM_API_KEY`、`EMBEDDING_API_KEY`、`MCP_DEV_TOKEN` 与 `ENCRYPTION_SECRET_KEY`。

### 本地三件套一键启动（开发态）
```powershell
# 双击或命令行运行，自动起中间件并在 3 个独立窗口常驻启动 ARQ / FastAPI / Vite (LIVE)
.\start-dev.bat
```

### 手动分步启动
```powershell
# 1. 启动中间件
docker compose up -d postgres redis minio

# 2. ARQ Worker（后端代码修改后需手动重启）
cd D:\workspace\novel-platform\backend
$env:LITELLM_LOCAL_MODEL_COST_MAP="True"
uv run arq app.workers.WorkerSettings

# 3. FastAPI 后端（http://127.0.0.1:8000，含 /mcp/）
cd D:\workspace\novel-platform\backend
$env:LITELLM_LOCAL_MODEL_COST_MAP="True"
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 4. Vite 前端（http://127.0.0.1:5173，LIVE 模式）
cd D:\workspace\novel-platform\frontend
$env:VITE_USE_MOCK="false"
$env:VITE_API_BASE_URL="http://127.0.0.1:8000"
npm run dev
```

### 全容器启动（生产验证态）
```powershell
docker compose up -d --build
```

### 回归测试与契约同步
```powershell
# 后端全量单测（使用隔离库 novel_test，不污染 novel_db）
cd D:\workspace\novel-platform\backend
$env:LLM_MOCK_MODE="true"
uv run pytest -q

# 前端类型检查与生产构建
npm --prefix D:\workspace\novel-platform\frontend run build

# 后端路由变更后同步 OpenAPI 与前端类型
cd D:\workspace\novel-platform\backend
uv run python export_openapi.py
npm --prefix D:\workspace\novel-platform\frontend run gen:api

# 官方 MCP Server 8 工具真机联调自检
cd D:\workspace\novel-platform\backend
uv run python scripts/verify_mcp_live.py --base-url http://127.0.0.1:8000
```

---

## 4. MCP 接入信息

- **Endpoint**：`http://127.0.0.1:8000/mcp/`（Streamable HTTP，请求头需带 `Accept: application/json, text/event-stream`）
- **鉴权头**：`Authorization: Bearer <MCP_DEV_TOKEN>`（值见本地 `.env`）
- **已暴露 8 个工具**：
  - 同步短工具：`query_lorebook`、`get_world_state`、`check_consistency_gates`、`deslop_text`、`confirm_workflow`、`get_workflow_status`
  - 异步长工具：`create_book_outline`、`write_next_chapter`（立即返回 `workflow_id`）

---

## 5. 关键工程约定与避坑清单

1. **ARQ Worker 无热重载**：修改 `backend/` 代码后，FastAPI（`--reload`）会自动重载，但 **ARQ Worker 必须手动重启**才能加载新代码。
2. **多租户与乐观锁**：所有业务表强制携带 `workspace_id`、`created_by`、`version`，写接口必须校验 `If-Match` 并在版本不匹配时返回 `409`。
3. **归约器守护测试**：修改 `backend/app/modules/ledger/reducer.py` 后务必执行 `test_reducer_guards.py` 与 `test_v1_0_1_hotfix.py`，确保空壳过滤、状态词过滤、围栏容错与伏笔单调性不被破坏。
4. **安全与密钥**：BYOK Key 仅以 AES-256-GCM 密文存入 `user_api_keys`，API 仅返回脱敏掩码；严禁将 `.env` 或 `evals/stress_corpus/` 提交到 Git。
5. **旁路门禁不阻塞主链路**：`sidecar_node` 设有 `120s` 硬超时保底，超时自动跳过并落库正文与 15 维快照。
