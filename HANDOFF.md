# Project Handoff Guide (HANDOFF.md)

> **项目**：墨衡 Novel Platform（长篇网文 AI 写作平台）  
> **仓库路径**：`D:\workspace\novel-platform`（GitHub：`hzblkm/novel-platform`，当前可见性：**PUBLIC**）  
> **当前基线**：`main`（最新里程碑标签：**`v1.3.0`**；前序标签：`v0.1.0-ma`、`v1.0.0-mvp`、`v1.0.1`、`v1.0.2`、`v1.1.0-w6`、`v1.1.1`、`v1.1.2`、`v1.2.0`）  
> **面向对象**：接手本项目的后续开发者或 AI Agent（如 Orca）

---

## 1. 必读只读契约（动手前请先阅读）

修改任何代码前，请先完整阅读以下文件并严格遵守其约束：

1. [`AGENTS.md`](./AGENTS.md) — 技术栈红线、目录隔离规范、核心架构约束
2. [`contracts/schema.sql`](./contracts/schema.sql) — PostgreSQL 16 + `pgvector`（1024 维）关系与向量表结构
3. [`contracts/openapi.yaml`](./contracts/openapi.yaml) — REST / SSE 接口契约
4. [`contracts/mcp_schema.json`](./contracts/mcp_schema.json) — 官方 MCP 工具契约
5. [`docs/plans/v1.5-prewriting-and-outline-spec.md`](./docs/plans/v1.5-prewriting-and-outline-spec.md) — 立项策划台与三级大纲扩展规格

---

## 2. 当前项目状态与已验收里程碑（W1–W6 & v1.1.2–v1.3.0）

### 后端 (`backend/`)
- **技术栈**：Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + Alembic + ARQ (Redis) + LiteLLM + 官方 Python `mcp` SDK
- **核心能力（已合入 `main`）**：
  - **MVP / v1.0–v1.0.2**：
    - 6 节点可断点续传写作 DAG（`rag_retrieve → outline_gen → wait_confirm → chapter_draft → hard_gates → sidecar_semantic_deslop → ledger_commit`），`workflows.step_artifacts` 为唯一真相源；
    - 15 维 `fact_snapshots` 确定性归约器（[`backend/app/modules/ledger/reducer.py`](./backend/app/modules/ledger/reducer.py)），内置代码围栏容错、伏笔单调防回退、空壳 `location_features` 过滤与 `conflict_progress` 状态字面量过滤；
    - RRF 混合检索（`jieba` 分词 GIN `tsv` + BGE-M3 1024 维 HNSW），实测千万字语料 P95 `132.17ms`；内置 Embedding `429` 指数退避重试（`2s/4s/8s`）与纯全文检索自动降级；
    - 全量业务 REST API（作品/世界观/章节 CRUD、15 维快照与 `open_loops` 校准、`If-Match` 409 乐观锁、历史章节改写标脏与异步重算 `lore_chunks`、Lore 资料切块入库、BYOK AES-256-GCM 加密与脱敏掩码）；
    - 官方 Streamable HTTP MCP Server（挂载 `/mcp/`，Bearer Token 鉴权）。
  - **W1–W3（v1.5 预写与三级大纲）**：三级大纲引擎（L1/L2/L3）与 A/B 分支状态机、Pre-writing Hub 与 4 个蓝图 Skill 插件、门禁豁免与全闭环 E2E 验收测试。
  - **W4（TrendStyleProfile）**：`TrendStyleProfile` 契约、PUA/禁用词防护、切片注入、不变量重写、节奏评测与 3 步式开书档案草拟 HITL。
  - **W5（四开书模式与模板库）**：`plan` / `guided` / `free` / `template` 四种开书模式（快速自由开书零 LLM 耗时）及实证模板库（`v17_book_templates.sql`）。
  - **W6（`v1.1.0-w6`）**：逐字流式体验（`stream_bus.py`）、15 维快照一键重同步（`resync.py`，无 `max_tokens` 硬上限，保留 `reasoning_effort="low"` 与 `75s/85s` 超时防护；非 Mock 模式 RAG 重建异步入队 ARQ Worker）、硬防穿帮与信息差边界校验、滚动续批 L3 细纲、章尾钩子 3 选 1、Checkpoint 体检与 `v18`（`scene_type` / checkpoints）迁移。
  - **近期增量与热修（`750a6ac..483e7b6` / `v1.1.1`）**：
    - `8bc64fd`：零 LLM 连续性硬校验（[`continuity.py`](./backend/app/modules/pipeline/continuity.py)：`timeline_regression` / `counter_regression` / `state_conflict`）与有界局部修补（[`patch.py`](./backend/app/modules/pipeline/patch.py)：`POST /api/v1/books/{book_id}/chapters/{num}/review/patch`，仅传冲突前后各 2 句 + 一条账本真值，返回严格 5 字段 JSON）；
    - `ab64a0c`：快照重同步护栏（01 时间锚点防回退、06 `预载进度 XX%` 单调不减、13 灵气潮汐倒计时同步与过期限时项清理）；
    - `b8c8d24`：Checkpoint 卷摘要反查 `C*/ITEM*/F*/FAC*` 中文名、去重 `第5章(第5章)`，续批生成具象章名与卷核心矛盾/高潮设计；
    - `ef2767c`：草稿 L3 大纲单删（`DELETE /api/v1/books/{book_id}/outline/chapters/{num}`）与批量清理（`POST /api/v1/books/{book_id}/outline/chapters/batch-delete`），严禁删除已发布/有正文内容；修复 `item_states` 误映射 `"主角"` 及章名半截动词/裸 ID；
    - `483e7b6`：`service.py` `_coerce_traits()` 防止将字符串 `traits` 拆成单字列表（并兼容还原历史单字数组）；`dag.py` `sanitize_prose_markdown()` 剥离正文首行重复的 `【第 X 章 ……】` 标题。
  - **近期增量与发版（`0a5c43e..7150395` / `v1.1.2`）**：
    - `0a5c43e`：升级 [`single_deconstruct.py`](./backend/app/plugins/skills/single_deconstruct.py) 支持批量导入前 20–30 章明文正文（`MAX_BATCH_CHAPTERS = 30`），零 LLM 提取并输出 `deconstruction_notes["empirical_metrics"]`（黄金三章落点、高潮周期、金手指代价曲线、对话占比与句长指纹）；
    - `c39bbd3`：新增轻量商业书名与简介生成器；
    - `40e4c5f`：[`start-dev.bat`](./start-dev.bat) 统一收口为等待 PostgreSQL 就绪后执行幂等 `uv run alembic upgrade head` + `uv run alembic current`（覆盖 `0001`–`0004` / `v15`–`v18`），失败即中止启动以防 schema 漂移；
    - `7150395`：打通 `empirical_metrics` 与 `TrendStyleProfile` 前后端联动：[`service.py`](./backend/app/modules/trend_profile/service.py) `build_profile_draft_from_kit()` 自动映射实证指标至文风画像草稿（向后兼容）；前端 [`IdeationWorkshopTab.tsx`](./frontend/src/features/prewriting/IdeationWorkshopTab.tsx) 新增 4 项结构化实证指标卡与「应用到文风画像」按钮（复用 `FreezeProfileModal`）。
  - **P0–P3 闭环与发版（`7150395..7f4ab48` / `v1.2.0`）**：
    - **P0 护栏与两层顶栏 IA**：新增 `pending_confirmations` 待确认冲突队列（`accept` 有界 Patch / `reject` 仅关单）、`books.locked_entities` 核心卡锁定（归约 / resync / 归档防静默覆写）、`POST /api/v1/books/{book_id}/workflows/{workflow_id}/rollback` 整轮回滚（同步回滚 `fact_snapshots` 护栏 + `If-Match` 409）及 `DELETE /api/v1/books/{book_id}`（保留 `planning_kits` 蓝图）；同步 `0005_p0_pending_locked_rollback`。
    - **P1 技法资产、归档降噪与量化文风**：新增工作区级 `writing_skills` 与 3 槽位挂载（`outline_rhythm` / `prose_dialogue` / `deslop_polish`）、优先级锁与 BYOK 透传（`0006_p1_writing_skills`）；新增卷/实体/伏笔归档降噪与 `locked` 豁免（`0007_p1_volume_archive`）；新增 `StyleMetricsTarget` 量化文风区间与纯规则章后 `style_drift` 旁路偏移检测。
    - **P2 拆书卡片化、批量消痕与单章临时覆盖**（零新增迁移）：`single_deconstruct` 输出 5 类定量离散卡与 `sample_scope`；[`pack_importer.py`](./backend/app/plugins/skills/pack_importer.py) 支持纯标准库导入 100 章+ 外部 `.zip` 拆书包（防 Zip Slip、流式限额、`state.json` 漏卷容错、节拍 `dict` 可读中文格式化 `7f4ab48`）并一键沉淀带 `tags` 的 Skill；新增 `POST /api/v1/books/{book_id}/chapters/batch-audit` 只读预审/消痕改写预览与双栏 Diff/TXT 导出；支持 Skill 页内直编、标签筛选与单章临时 `skill_overrides` 覆盖。
    - **P3 多模型路由与创作地图**（零新增迁移）：在 `workspaces.settings` 新增 `model_profiles`（最多 12 个，独立 Key AES-256-GCM 加密存 `user_api_keys` 且脱敏回显）与三档 `task_routing`（`outline_plan` / `draft_bulk` / `polish_climax`），新增 `GET/PUT /api/v1/settings/model-routing` 及 `workflow/start`、`review/run`、`batch-audit` 的 `model_profile_id` 临时覆盖与脱敏 `resolved_llm` 元数据。
  - **v1.3.0 工作台升级、故事圣经可视化与番茄生态插件（`eb509a2..f400433`，零新增迁移）**：
    - **双层混合故事圣经 API**（[`backend/app/api/v1/story_bible.py`](./backend/app/api/v1/story_bible.py)）：`GET /api/v1/books/{book_id}/story-bible` 聚合最新 15 维 `fact_snapshots`、`workspaces.settings["story_bible_profiles"]` 静态底稿、`open_loops` 及实体锁/归档态；`PUT /api/v1/books/{book_id}/story-bible/profiles` 强校验 `If-Match` 乐观锁（409）；`POST /api/v1/books/{book_id}/open-loops` 支持自动递增 `LOOP-001` 或自定义编号新建伏笔。
    - **单章质量诊断引擎**（[`backend/app/modules/pipeline/chapter_analyze.py`](./backend/app/modules/pipeline/chapter_analyze.py)）：`POST /api/v1/books/{book_id}/chapters/{num}/analyze` 提供确定性 5 维评分（节奏/钩子/张力/人物一致性/文笔）+ 可选单次 LLM 深度点评（无 Key/异常自动优雅降级至 `analysis_mode="deterministic"`）。
    - **番茄生态插件链**（`d961391..f0bad3c`）：新增 `rank_radar` 与 `publisher` 后端插件及 Chrome MV3 `extensions/fanqie-rank-sync`（升级至 v1.2.0 智能填充、独立章号与标题清洗、绑定直达 URL 持久化）。
    - **审校与重同步修复**（`5f40f63`、`f207a59`）：修复中文分钟解析及引号内截止时间导致的 `time_regression` 误报；修复 `snapshot/resync` 占位符覆写与统一 LLM 路由。
- **测试状态**：
  - `v1.3.0` 全量 `pytest app/tests` 实测 **193 passed / 0 failed**（含新增 `test_story_bible_api.py` 4 项与 `test_chapter_analyze.py` 3 项，隔离库 `novel_test`）；
  - `alembic current`：`0007_p1_volume_archive (head)`，覆盖 `0001`–`0007`（`v15`–`v21`），`v1.3.0` 零新增迁移。

### 前端 (`frontend/`)
- **技术栈**：React 18 + TypeScript + Vite SPA + TailwindCSS + shadcn/ui + TipTap (ProseMirror) + Zustand + TanStack Query
- **当前状态**：
  - `VITE_USE_MOCK=false`（LIVE 模式）直连后端 REST/SSE，支持 F5 刷新回显、逐字流式写入、虚线高亮（`SidecarHighlightExtension.ts`）、精确「定位」与零光标跳动一键替换（空 `replacement` 保持禁用）；
  - 复用上述 UI 接入连续性硬校验告警与局部 Patch 修订；
  - [`studioMappers.ts`](./frontend/src/services/studioMappers.ts) 已美化 03/04/05/07/11/13/15 维度旧版 JSON / 花括号 / 裸占位展示；
  - [`OutlineStudioDrawer.tsx`](./frontend/src/features/outline/OutlineStudioDrawer.tsx) 支持待撰写 L3 悬停单删与顶部「批量清理待撰写」确认面板（已于 `17b16b2` 修复 Hooks 顺序白屏）；
  - [`prewriting.ts`](./frontend/src/api/prewriting.ts) 已兼容字符串与历史单字数组的 `secret_or_flaw` 渲染；
  - 已完成两层顶栏 IA 重构（一级固定 `作品 | 立项 | 资产库 | 设置`）、右栏 `待确认 (N)` 与「撤销本轮」、书架删书二次确认、左栏快捷实体锁定与归档开关、中栏「＋ 挂载 Skill」3 槽位挂载与「仅本章生效」临时覆盖、Skill 库页内直编与标签筛选、`DeconstructCardsPanel` 与外部 ZIP 导入入口、`BatchDeslopAuditModal` 双栏对照/「只看改动」/「同步滚动」/导出 TXT、`ModelRoutingPanel` 与「本章临时切模型」、以及右上角 `?` 4 步创作地图抽屉（`GuideMapDrawer.tsx`）与可关闭空态引导；
  - **`v1.3.0` 新版沉浸式工作台与可视化视图**：
    - 三套一键切换主题（`cinnabar-scroll` 暖笺朱砂 / `ink-paper` 墨衡素宣 / `night-study` 夜读松烟，`localStorage` 持久化）；
    - 独立 `useWorkbenchStore` 多标签状态管理：`WorkbenchNavSidebar`（4 模式图标切换：导航 / 卷章树 / 全书速搜 / 15 维快照）、`WorkspaceTabBar`（多标签页签 + 精简书内工具）、`WorkbenchStatusBar` + `WorkflowLogDrawer`（书架、运行日志、恢复界面、主题与 API 状态胶囊）；
    - 独立 `BookshelfHomeView`（书架首页仪表盘与快速开篇 CTA）与 `WorldBiblePageView`（整页世界观圣经）；
    - Phase 2 可视化：`CharacterCardsView`、`RelationshipGraphView`（`@xyflow/react`）、`FactionsView`、`ForeshadowingBoardView`、`StyleLabView`；
    - Phase 3 单章闭环与状态总览：`ChapterPolishView`（双栏精修对照与逐段采纳写回）、`ChapterAnalyzeView`（5 维诊断报告与段落定位）、`StoryStatusView`（时间轴/信息差/誓言倒计时/脏快照巡检）；
  - `npm --prefix frontend run build`（`tsc -b && vite build`）**0 错误通过**；Playwright Chromium LIVE 联调实测 **15/15 通过**（0 控制台报错、0 请求失败）。

### 容器与评测 (`docker-compose.yml` / `evals/`)
- **生产打包**：[`backend/Dockerfile`](./backend/Dockerfile)（多阶段 `uv` 构建，单镜像支持 `api` 与 `worker`）+ [`docker-compose.yml`](./docker-compose.yml)（含 `postgres`、`redis`、`minio`、`api`、`worker` 及健康检查）。
- **评测基准**：100 条一致性评测集实测真实 LLM 综合准确率 `97.0%`（[`evals/report.md`](./evals/report.md)），千万字 HNSW 压测报告见 [`evals/hnsw_report.md`](./evals/hnsw_report.md)。

### 本地实测数据 (`novel_db`)
- 测试作品《问道沧溟》（`book_id` & `workspace_id`: `00000000-0000-4000-8000-000000000001`）已完成第 42–45 章真机连载、15 维快照归约与底账校准。

---

## 3. 明确剩余待办与已知风险 / 技术债

1. **ARQ Worker 无热重载**：
   - 修改 `backend/` 代码后，FastAPI（`--reload`）会自动重载，但 **ARQ Worker 必须手动重启**才能加载新代码（如 `recompute_lore_chunks` 异步向量重建）。
2. **Worktree 分支归档（可选）**：
   - `v1.1.2` 发版已清理完全合入 `main` 的 4 个 `feat/*` 历史分支（`feat/backend-core`、`feat/frontend-ui`、`feat/ma-integration`、`feat/w3-fullstack-persistence`）；本地仍保留 `hzblkm/w1-outline` ~ `hzblkm/w6-consistency-and-ux` worktree 分支，如需释放磁盘可后续按需移除 worktree。
3. **公开仓库安全意识**：
   - `hzblkm/novel-platform` 当前为 **`PUBLIC`** 仓库，提交前务必确认不包含 `.env`、`frontend/.env.local`、私钥或任何明文 API Key。
4. **`[BACKLOG]` 翻译当前章节（网文出海多语种翻译）**：
   - 已明确暂缓、不纳入 `v1.3.0`。后续有明确出海需求时，可在左侧「创作中心」新增入口，后端基于 `workflows` 异步抽取 `fact_snapshots` 专有名词构建术语表（Glossary），前端提供双栏对照与译文导出。

---

## 4. 常用开发、测试与部署命令（PowerShell）

### 环境准备
- 根目录 `.env` 已被 `.gitignore` 忽略（严禁提交）；新机器部署请复制 [`.env.example`](./.env.example) 为 `.env` 并填入真实的 `DEFAULT_LLM_API_KEY`、`EMBEDDING_API_KEY`、`MCP_DEV_TOKEN` 与 `ENCRYPTION_SECRET_KEY`。

### 本地三件套一键启动（开发态）
```powershell
# 双击或命令行运行，自动起中间件、执行幂等 alembic upgrade head (0001–0007)，并在 3 个独立窗口常驻启动 ARQ / FastAPI / Vite (LIVE)
.\start-dev.bat
```

### 手动分步启动
```powershell
# 1. 启动中间件
docker compose up -d postgres redis minio

# 2. 执行迁移（确保 v15-v21 / 0001-0007 全部到位）
cd D:\workspace\novel-platform\backend
uv run alembic upgrade head

# 3. ARQ Worker（后端代码修改后需手动重启）
cd D:\workspace\novel-platform\backend
$env:LITELLM_LOCAL_MODEL_COST_MAP="True"
uv run arq app.workers.WorkerSettings

# 4. FastAPI 后端（http://127.0.0.1:8000，含 /mcp/）
cd D:\workspace\novel-platform\backend
$env:LITELLM_LOCAL_MODEL_COST_MAP="True"
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 5. Vite 前端（http://127.0.0.1:5173，LIVE 模式）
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

# 官方 MCP Server 真机联调自检
cd D:\workspace\novel-platform\backend
uv run python scripts/verify_mcp_live.py --base-url http://127.0.0.1:8000
```

---

## 5. MCP 接入信息

- **Endpoint**：`http://127.0.0.1:8000/mcp/`（Streamable HTTP，请求头需带 `Accept: application/json, text/event-stream`）
- **鉴权头**：`Authorization: Bearer <MCP_DEV_TOKEN>`（值见本地 `.env`）
- **核心工具**：
  - 同步短工具：`query_lorebook`、`get_world_state`、`check_consistency_gates`、`deslop_text`、`confirm_workflow`、`get_workflow_status`
  - 异步长工具：`create_book_outline`、`write_next_chapter`（立即返回 `workflow_id`）

---

## 6. 关键工程约定与避坑清单

1. **ARQ Worker 无热重载**：修改 `backend/` 代码后，FastAPI（`--reload`）会自动重载，但 **ARQ Worker 必须手动重启**才能加载新代码。
2. **多租户与乐观锁**：所有业务表强制携带 `workspace_id`、`created_by`、`version`，写接口必须校验 `If-Match` 并在版本不匹配时返回 `409`。
3. **归约器与 resync 守护测试**：修改 `backend/app/modules/ledger/reducer.py` 或 `resync.py` 后务必执行 `test_reducer_guards.py`、`test_v1_0_1_hotfix.py` 与 `test_snapshot_resync_guards.py`，确保空壳过滤、状态词过滤、围栏容错、伏笔单调性、01 时间防回退、06 预载进度单调不减与 13 倒计时同步不被破坏。
4. **安全与密钥**：BYOK Key 仅以 AES-256-GCM 密文存入 `user_api_keys`，API 仅返回脱敏掩码；严禁将 `.env` 或 `evals/stress_corpus/` 提交到 Git。
5. **旁路门禁不阻塞主链路**：`sidecar_node` 设有硬超时保底，超时自动跳过并落库正文与 15 维快照；局部 Patch 接口严禁传入整章正文。
