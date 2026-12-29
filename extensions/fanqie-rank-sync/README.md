# 墨衡创作助手（Chrome MV3 · v1.1.0）

本地双能力浏览器扩展，保留在 `extensions/fanqie-rank-sync/` 目录下，同时支持：
1. **番茄榜单采集**：在 `https://fanqienovel.com/rank` 一键采集可见榜单条目并直推本地墨衡后端（`http://127.0.0.1:8000`）。
2. **平台发文草稿填充**：接收墨衡「推送到番茄草稿箱」指令后，凭 30 分钟 `draft_token` 拉取已清洗草稿并在 `https://fanqienovel.com/main/writer/` 提供「一键填充到当前编辑器」。**严格仅填充标题与正文，绝不自动点击「立即发布」**。

## 安装 / 升级步骤

1. 在 Chrome / Edge 地址栏打开 `chrome://extensions`（或 `edge://extensions`）。
2. 开启右上角「**开发者模式**」。
3. 首次安装点击「**加载已解压的扩展程序**」，选择 `extensions/fanqie-rank-sync`（或从墨衡下载并解压后的目录）；若已安装旧版 `1.0.0`，直接点击扩展卡片上的「**刷新**」按钮升级至 `1.1.0`。
4. 回到墨衡页面刷新即可自动识别 `rank_sync` 与 `publisher` 双能力。
