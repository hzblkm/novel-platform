# 墨衡 · Novel Platform

长篇网文 AI 协同创作台（面向长篇连载的状态账本、流式正文、旁路审校与三级大纲工作台）。  
关联 companion MCP 服务：`novel-radar`（负责榜单快照采集、高频梗提取与风格档案草拟；本仓库通过 [`contracts/trend_style_profile.schema.json`](./contracts/trend_style_profile.schema.json) 契约消费风格档案）。

> **当前基线**：`main`（最新标签：`v1.3.0`，前序：`v0.1.0-ma` / `v1.0.0-mvp` / `v1.0.1` / `v1.0.2` / `v1.1.0-w6` / `v1.1.1` / `v1.1.2` / `v1.2.0`）

---

## 1. 技术栈与目录结构

| 层级 | 技术栈 |
| --- | --- |
| **Backend** (`backend/`) | Python 3.12 · FastAPI · SQLAlchemy 2.0 (async) · Alembic · ARQ (Redis) · LiteLLM · 官方 Python `mcp` SDK（Streamable HTTP `/mcp/`） |
| **Frontend** (`frontend/`) | React 18 · TypeScript · Vite (纯 SPA) · TailwindCSS · shadcn/ui · TipTap (ProseMirror) · `@xyflow/react` · Zustand · TanStack Query |
| **Database & Infra** | PostgreSQL 16 + `pgvector`（BGE-M3 1024 维 + `jieba` 中文分词 GIN）· Redis 7 · MinIO (S3 兼容) |

```text
novel-platform/
├── backend/              # FastAPI API、ARQ Worker、写作 DAG、15 维账本、RAG、MCP Server 与 migrations/
├── frontend/             # React 18 SPA（多主题多标签工作台、TipTap 编辑器、故事圣经可视化、单章精修/诊断）
├── extensions/           # Chrome MV3 扩展（fanqie-rank-sync：榜单同步 + 草稿箱智能填充 v1.2.0）
├── contracts/            # 【只读契约】schema.sql、openapi.yaml、mcp_schema.json、JSON Schema
├── evals/                # 一致性/节奏评测集与 HNSW 压测脚本（run_eval.py、benchmark_hnsw.py）
├── docs/                 # 设计规格与阶段计划（docs/plans/v1.5-prewriting-and-outline-spec.md 等）
├── docker-compose.yml    # 本地中间件与容器编排（postgres / redis / minio / api / worker）
├── start-dev.bat         # Windows 一键启动脚本（中间件 + Worker + FastAPI + Vite LIVE）
├── AGENTS.md             # 【只读】项目工程红线与核心架构约束
└── HANDOFF.md            # 交接说明、测试基线与剩余技术债
```

---

## 2. 核心功能里程碑（W1–W6 & v1.1.2–v1.3.0）

| 里程碑 | 核心能力 |
| --- | --- |
| **MVP / v1.0–v1.0.2** | 6 节点可断点续传写作 DAG（`workflows.step_artifacts` 为唯一真相源）、15 维 `fact_snapshots` 确定性归约器、RRF 混合检索（`jieba` GIN + 1024 维 HNSW）、REST/SSE 全链路、`If-Match` 409 乐观锁、历史改写标脏与异步重算 `lore_chunks`、BYOK AES-256-GCM 加密、Streamable HTTP MCP Server |
| **W1–W3 (v1.5)** | 三级大纲引擎（L1/L2/L3）与 A/B 分支状态机、开书预写中心（Pre-writing Hub）与 4 个蓝图 Skill 插件、前端三级大纲工作台抽屉与门禁豁免 |
| **W4 (Trend Profile)** | `TrendStyleProfile` 契约、PUA/禁用词防护、切片注入、不变量重写、节奏评测与 3 步式开书档案草拟 HITL |
| **W5 (Start Modes & Templates)** | **4 种开书模式**（`plan` / `guided` / `free` / `template`，其中快速自由开书零 LLM 耗时）与**实证模板库**（`book_templates` 契约与 `v17` 表结构） |
| **W6 (v1.1.0-w6)** | **逐字流式**体验优化（`stream_bus.py`）、**去 AI 味虚线高亮**（`SidecarHighlightExtension.ts` + 旁路审校面板）、**15 维账本快照一键重同步**（含 LLM 超时防护与 RAG 切片异步入队重建，避免阻塞 HTTP）、**硬防穿帮与信息差边界**校验、**滚动续批 L3 细纲**、**章尾钩子 3 选 1**、**Checkpoint 体检**与 `v18`（`scene_type` / checkpoints）迁移 |
| **v1.1.1 (`750a6ac..483e7b6`)** | 零 LLM 连续性硬校验与局部 Patch、快照重同步护栏、Checkpoint 摘要与续批标题优化、草稿 L3 删除/批量清理、人物树与首行标题小修 |
| **v1.1.2 (`0a5c43e..7150395`)** | 批量拆书与实证指标提取、轻量商业书名与简介生成器、`start-dev.bat` 迁移收口至 Alembic、`empirical_metrics` → `TrendStyleProfile` 一键联动 |
| **v1.2.0 (`7150395..7f4ab48`)** | P0 待确认队列 / 核心卡锁定 / 整轮回滚 / 二层顶栏 IA、P1 三槽位 Writing Skills / 卷与实体归档降噪 / 文风偏移规则检测、P2 5 类拆书卡片 / 100 章+ ZIP 拆书导入 / 发书前批量去 AI 味双栏 Diff 与 TXT 导出 / Skill 页内直编与标签 / 单章临时 Skill 覆盖、P3 多模型档位与三档任务路由（含单章临时切模型）与 4 步创作地图抽屉 |
| **v1.3.0 (`eb509a2..f400433`)** | **多主题多标签沉浸式工作台**（暖笺朱砂 / 墨衡素宣 / 夜读松烟三主题、左侧 4 模式控制台、多标签工作栏、底栏日志抽屉、独立书架首页与整页世界观圣经）、**双层混合故事圣经可视化**（`story-bible` 零迁移聚合/静态底稿 API、人物卡片墙、`@xyflow/react` 关系图谱、组织势力、四列伏笔看板、风格实验室）、**单章深度闭环与故事状态总览**（`POST /chapters/{num}/analyze` 5 维诊断、双栏精修工作台、时间线/信息差/誓言倒计时）、**番茄生态插件与 MV3 扩展 v1.2.0**（榜单雷达同步、草稿箱智能填充）、`time_regression` 与 `snapshot/resync` 误报/覆写修复 |

### `v1.3.0` 已合入改动摘要（`v1.2.0 → v1.3.0`）

- **多主题多标签沉浸式工作台（`f400433`）**：新增独立 `useWorkbenchStore` 与 3 套实时可切换主题（`cinnabar-scroll` 暖笺朱砂 / `ink-paper` 墨衡素宣 / `night-study` 夜读松烟，`localStorage` 持久化）；左侧导航控制台支持 4 模式切换（导航 / 卷章目录树 / 全书速搜 / 15 维事实锚点）；顶部紧凑多标签栏（支持章节页签与高频书内工具）；底部状态工具栏集成书架、运行日志抽屉、恢复界面、字数/版本、主题与模型路由胶囊；新增独立 `BookshelfHomeView`（书架首页 + 快速开篇 CTA + 近期章节速览）与 `WorldBiblePageView`（整页世界观圣经）。
- **双层混合故事圣经可视化（`f400433`，零新增数据库迁移）**：采用「`workspaces.settings["story_bible_profiles"]` 静态底稿 + `fact_snapshots` / `open_loops` / 实体锁动态快照」双层混合架构，不改动只读 `contracts/schema.sql`。新增 `GET /api/v1/books/{book_id}/story-bible`、`PUT /api/v1/books/{book_id}/story-bible/profiles`（`If-Match` 409 乐观锁）与 `POST /api/v1/books/{book_id}/open-loops`；前端新增人物卡片墙（`CharacterCardsView`）、`@xyflow/react` 交互式关系图谱（`RelationshipGraphView`）、组织势力（`FactionsView`）、四列伏笔看板（`ForeshadowingBoardView`）与风格实验室（`StyleLabView`）。
- **单章深度闭环与故事状态总览（`f400433`）**：后端新增 `chapter_analyze.py` 与 `POST /api/v1/books/{book_id}/chapters/{num}/analyze`（确定性 5 维指标 + 可选单次 LLM 点评，无 Key/异常优雅降级）；前端新增 `ChapterPolishView`（去 AI 味/文风重写双栏对照与逐段采纳写回）、`ChapterAnalyzeView`（综合得分与 5 维诊断，支持点击段落定位回编辑器）与 `StoryStatusView`（纵向时间线、秘密信息差、契约誓言与倒计时、全书脏快照巡检）。
- **P3 番茄生态插件链与 MV3 扩展（`d961391..f0bad3c`）**：新增 `rank_radar` 榜单雷达插件、`publisher` 草稿箱推送插件（含 `bind-url` 直达持久化与书名元数据）及 Chrome MV3 `fanqie-rank-sync` 扩展（升级至 v1.2.0 智能填充、独立章号与标题清洗）；前端接入榜单同步入口、安装引导弹窗、模板新鲜度徽标与一键推送番茄草稿箱按钮。
- **稳定性与准确性修复（`5f40f63`、`f207a59`）**：修复中文分钟解析及引号内截止时间导致的 `time_regression` 误报；修复 `snapshot/resync` 中占位符覆写与 LLM 路由统一。
- **测试基线**：后端全量 `pytest app/tests` **193 passed / 0 failed**（`v1.2.0` 为 170 passed）；前端 `npm run build` 0 错误；LIVE 前后端联调 Playwright 15/15 实测通过。

### `v1.2.0` 已合入改动摘要（`v1.1.2 → v1.2.0`）

- **P0 护栏、回滚与信息架构**：新增 `pending_confirmations` 待确认冲突队列（接受有界 Patch / 拒绝关闭）、`books.locked_entities` 核心卡锁定（归约/重同步/归档三处防静默覆写）、按 `workflow_id` 整轮正文与账本快照回滚（`If-Match` 409 乐观锁）；新增 `DELETE /api/v1/books/{book_id}`（硬删书籍并保留 `planning_kits` 蓝图）；前端升级为两层顶栏 IA（一级固定 `作品 | 立项 | 资产库 | 设置`）。
- **P1 技法资产、长篇降噪与量化文风**：新增工作区级 `writing_skills` 资产库（`.md/.txt/.zip` 上传与安全解析）与书籍 3 槽位挂载（`outline_rhythm` / `prose_dialogue` / `deslop_polish`），严格执行优先级锁（世界观与 15 维快照 > `locked` 核心卡 > Skill > 默认 Prompt）并透传 BYOK 配置；新增 `book_volumes` / 实体 / 伏笔归档降噪（RAG 与写手默认过滤，`locked` 豁免，支持「调回本卷」与左栏快捷锁定）；新增 `StyleMetricsTarget` 量化文风区间与纯规则章后 `style_drift` 旁路偏移检测。
- **P2 拆书闭环、批量消痕与单章临时覆盖**：
  - **P2-8a / P2-8b 拆书卡片化与外部 ZIP 导入**：`single_deconstruct` 输出 5 类定量离散卡（文风指纹 / 开篇公式 / 悬念钩子 / 角色框架 / 嗨点节拍）与 `sample_scope`；新增纯标准库外部 100 章+ 拆书 `.zip` 导入器（防 Zip Slip、流式体积上限、`state.json` 漏卷容错、节拍 `dict` 可读中文格式化修复），支持勾选卡片一键沉淀为带建议标签的 Writing Skill。
  - **P2-9 发书前批量去 AI 味预审**：新增 `POST /api/v1/books/{book_id}/chapters/batch-audit`（`scan_only` / `deslop_rewrite`），默认只读不落库，前端提供宽屏双栏对照、「只看改动」「同步滚动」、排版清洗与一键导出规范 `.txt`。
  - **P2-12 单章临时 Skill 覆盖与页内直编**：中栏支持「仅本章生效」临时切换/禁用 3 槽位 Skill（切章或生成后自动复位）；Skill 库支持页内直编新建与 `tags` 标签筛选。
- **P3 多模型路由与 4 步创作地图**：零迁移在 `workspaces.settings` 新增 `model_profiles`（最多 12 个，独立密钥 AES-256-GCM 加密且脱敏回显）与三档 `task_routing`（`outline_plan` / `draft_bulk` / `polish_climax`），新增 `GET/PUT /api/v1/settings/model-routing` 与严格优先级解析（单次临时覆盖 > 任务路由 > 默认 BYOK > 环境变量）；支持创作台「本章临时切模型」与批量去 AI 味临时切换精修档位；全局顶栏右侧新增低调 `?`「4 步创作地图」侧边抽屉与可关闭轻量空态引导。

### `v1.1.2` 历史改动摘要

- **`0a5c43e` 批量拆书与实证指标提取**：升级 `single_deconstruct.py` 支持批量导入前 20–30 章明文正文（`MAX_BATCH_CHAPTERS = 30`），零 LLM 提取并输出 4 项结构化指标至 `deconstruction_notes["empirical_metrics"]`：黄金三章落点、高潮周期（小/大高潮间隔章数）、金手指代价曲线、对话占比与句长指纹。
- **`c39bbd3` 轻量商业书名与简介生成器**：新增商业书名 + 简介生成能力及对应测试。
- **`40e4c5f` 迁移流程统一收口**：`start-dev.bat` 移除旧的逐条 `psql`（v15–v17）执行方式，统一等待 PostgreSQL 就绪后自动运行幂等 `uv run alembic upgrade head` 并打印 `uv run alembic current`（完整覆盖 `0001`–`0004` / `v15`–`v18`）。
- **`7150395` 拆书指标 → `TrendStyleProfile` 前后端联动**：`build_profile_draft_from_kit()` 自动将 `empirical_metrics` 映射至 `TrendStyleProfile` 草稿字段（向后兼容）；前端 `IdeationWorkshopTab.tsx` 新增 4 项结构化实证指标卡与「应用到文风画像」一键联动按钮。

### `v1.1.1` 历史改动摘要（`750a6ac..483e7b6`）

- **`8bc64fd` 零 LLM 连续性硬校验 + 有界局部 Patch 修订**：新增 `continuity.py`（`timeline_regression` / `counter_regression` / `state_conflict`）与 `patch.py`（`POST /api/v1/books/{book_id}/chapters/{num}/review/patch`，仅传冲突句前后各 2 句 + 一条账本真值，返回严格 5 字段 JSON），前端复用 W6-M1 虚线高亮、精确「定位」与无抖动一键替换。
- **`ab64a0c` 快照重同步护栏与 15 维展示美化**：`reducer.py` / `resync.py` 增加 01 时间锚点防回退、06 `预载进度 XX%` 单调不减、13 灵气潮汐倒计时同步与过期限时项清理；`studioMappers.ts` 美化 05/07/11/13/15 维度，过滤空壳 `N*` / `FAC*` / `O*` / `D*` 占位与 `known_by:[]` 裸字段。
- **`b8c8d24` Checkpoint 卷摘要与续批标题优化**：反查 `C* / ITEM* / F* / FAC*` 裸 ID 为中文名称、去重 `第5章(第5章)` 章名；`extend` 续批生成具象章名与真实卷核心矛盾/高潮描述。
- **`ef2767c` 草稿 L3 大纲删除与批量清理**：新增 `DELETE /api/v1/books/{book_id}/outline/chapters/{num}` 与 `POST /api/v1/books/{book_id}/outline/chapters/batch-delete`（严格保护已发布/有正文内容）；前端 `OutlineStudioDrawer.tsx` 增加悬停单删与顶部「批量清理待撰写」确认面板；修复持有物误映射为「主角」及章名半截动词/裸 ID 拼接问题。
- **`17b16b2` 前端白屏修复**：将 `OutlineStudioDrawer.tsx` 中批量清理相关的 `useState` / `useMemo` 移至 `if (!isOpen) return null` 之前。
- **`483e7b6` (`v1.1.1`) 人物树与首行标题小修**：前后端兼容处理 L1 生态人物树 `traits` / `secret_or_flaw`，字符串不再按单字拆成顿号（并还原历史单字数组）；`sanitize_prose_markdown()` 剥离正文首行重复的 `【第 X 章 ……】` 标题。

> 更早热修说明（`750a6ac`）：`POST /api/v1/books/{book_id}/chapters/{num}/snapshot/resync` 已移除推理模型易触发空返回的 `max_tokens` 硬上限，保留 `reasoning_effort="low"`、`75s/85s` 超时防护及失败日志预览；非 Mock 模式下 RAG `lore_chunks` 重建自动异步入队 ARQ Worker。

---

## 3. 本地启动与数据库迁移

### 数据库迁移现状（已统一收口至 Alembic）

仓库当前保留 `backend/migrations/v*.sql` 作为归档参考，**运行时迁移已统一收口为幂等 Alembic 版本链**（`0001`–`0007`，完整覆盖 `v15`–`v21`，P2/P3 零新增迁移）：

| 版本 | 归档 SQL (`backend/migrations/`) | Alembic (`backend/migrations/versions/`) |
| --- | --- | --- |
| `v15` | `v15_prewriting_outline.sql` | `0001_v15_prewriting_and_outline.py` |
| `v16` | `v16_trend_style_profile.sql` | `0002_v16_trend_style_profile.py` |
| `v17` | `v17_book_templates.sql` | `0003_v17_book_templates.py` |
| `v18` | `v18_w6_scene_type_and_checkpoints.sql` | `0004_v18_w6_scene_type_and_checkpoints.py` |
| `v19` | `v19_p0_pending_locked_rollback.sql` | `0005_p0_pending_locked_rollback.py` |
| `v20` | `v20_p1_writing_skills.sql` | `0006_p1_writing_skills.py` |
| `v21` | `v21_p1_volume_archive.sql` | `0007_p1_volume_archive.py` |

- **`start-dev.bat` 启动时已自动等待 PostgreSQL 就绪并执行幂等 `uv run alembic upgrade head`**（随后打印 `uv run alembic current`），失败即中止启动以防 schema 漂移。
- 手动检查或升级命令：

```powershell
cd backend
uv run alembic upgrade head
uv run alembic current
```

### 方式 A：Windows 一键启动（开发态 LIVE）

```powershell
# 启动 PostgreSQL / Redis / MinIO，自动执行 alembic upgrade head (0001–0007)，并在 3 个独立窗口启动 ARQ Worker、FastAPI (:8000)、Vite (:5173)
.\start-dev.bat
```

### 方式 B：手动分步启动

```powershell
# 1. 启动基础设施依赖（PostgreSQL 16 + pgvector / Redis 7 / MinIO）
docker compose up -d postgres redis minio

# 2. 执行数据库迁移
cd backend
uv run alembic upgrade head

# 3. 分别启动 Worker 与后端 API（端口 8000，含 /mcp/）
uv run arq app.workers.WorkerSettings
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 4. 启动前端（另开终端，端口 5173）
cd ..\frontend
npm run dev
```

### 常用检查、测试与评测命令

```powershell
# 后端单元测试（测试夹具自动隔离至独立 novel_test 库）
cd backend && uv run pytest -q

# 前端类型检查与生产构建
npm --prefix frontend run build

# 后端路由变更后同步 OpenAPI 与前端类型
cd backend && uv run python export_openapi.py
npm --prefix frontend run gen:api

# 健康检查
curl http://127.0.0.1:8000/health

# 评测与压测脚本（见 evals/report.md 与 evals/hnsw_report.md）
python evals/run_eval.py
python evals/benchmark_hnsw.py
```

---

## 4. 环境变量说明

- **后端 / 根目录**：复制 [`.env.example`](./.env.example) 为 `.env`（已被 `.gitignore` 忽略，严禁提交）。主要包含：
  - `DATABASE_URL`、`REDIS_URL`、`S3_*`
  - `ENCRYPTION_SECRET_KEY`、`MCP_DEV_TOKEN`
  - `EMBEDDING_*`（默认 SiliconFlow `BAAI/bge-m3` 1024 维）
  - `DEFAULT_LLM_MODEL`、`DEFAULT_LLM_BASE_URL`、`DEFAULT_LLM_API_KEY`、`LLM_MOCK_MODE`
  - `SIDECAR_*`（旁路语义审校模型、超时、重试与 `reasoning_effort`）
  - `LANGFUSE_*`（可选可观测性追踪）
- **前端**：参考 [`frontend/.env.example`](./frontend/.env.example) 配置 `frontend/.env.local`：
  - `VITE_USE_MOCK=false`（设为 `true` 时使用内置 Mock SSE，无需后端）
  - `VITE_API_BASE_URL=http://localhost:8000`（`start-dev.bat` 启动时自动覆写为 `http://127.0.0.1:8000`）

---

## 5. 关键开发红线

1. **严禁擅自修改只读契约**：`contracts/schema.sql`、`contracts/*.json`、`contracts/openapi.yaml` 与 [`AGENTS.md`](./AGENTS.md) 均为只读契约。
2. **表结构变更规范**：所有新增或修改字段必须走增量 SQL（`backend/migrations/v*.sql`）+ Alembic 迁移脚本（`backend/migrations/versions/`），保持与 `pgvector` 1024 维兼容，严禁降级为 SQLite。
3. **架构与目录约束**：
   - 前端为纯 React + Vite SPA，严禁引入 Next.js / SSR；
   - 业务表必须携带 `workspace_id`、`created_by`、`version` 并校验乐观锁；
   - SSE 事件仅限契约集合：`step_change`、`outline_delta`、`wait_confirm`、`draft_delta`、`gate_warning`、`deslop_diff`、`completed`、`error`；
   - 旁路语义门禁与去 AI 味必须独立推送，严禁阻塞正文流。

新接手的开发者或 AI Agent 动手前请先阅读：
- [`AGENTS.md`](./AGENTS.md) — 完整技术栈红线、目录隔离与核心架构约束
- [`HANDOFF.md`](./HANDOFF.md) — 项目交接背景、测试基线与当前剩余待办
