# AccessPulse US｜Round 02 验收测试与省 Token 运行报告

- **线上公开阅读地址**：https://timkok.github.io/accesspulse-us/
- **测试范围**：涵盖 R02 要求的 4 项专项验收（匿名手机测试、真实更新测试、隔离失败测试、日程验收）及 R01 回归测试。

---

## 一、R02 专项验收结果

| 测试项 | 测试输入与环境 | 预期结果 | 实测结果 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 匿名手机测试** | 全新未登录 Playwright Mobile（`390×844`, `is_mobile=True`, 无 Cookie）访问生产 URL，并测试匿名 `POST` 写入 | 无需登录、零横向溢出、显示 4 项新鲜度时间与缺口、走通“找事件(`Tysabri`)→看旧/新差异→打开原文链接→加入简报篮复制→返回保留筛选”，匿名写入被拒 | `mobile=390/390`, `href=https://www.uhcprovider.com/.../medicare-prescription-formulary-updates-2027.html`, `basket_copied=True`, `preserved_q=Tysabri`, `anon_POST_http=405`, `cloud_run_visible=True` | **PASS** |
| **2. 真实更新测试** | 1) 本地实跑 `node pipeline/daily_update.mjs` 两次（首次增量 + 二次无变化）；2) 云端 `gh workflow run weekday-morning-update.yml` 实跑写回并刷新线上；3) 隔离环境复核 `restoreR02Snapshot()` | 报告新增/修订/重复/未核实数量；无变化时跳过模型（0 Token）；重新读回生产站点可见云端运行记录；R02 11:30 ET 与 R01 07:00 ET 快照均可还原 | 本地：`added=0/0, calls=0, skipped=7`；云端 Run `46697138661` 写回 `RUN-1796144170570` 并在线上 `Token 账本` 读回；还原后保留精确 `21` 条事件与 `11:30 ET` 截止点 | **PASS** |
| **3. 隔离失败测试** | 在系统 `os.tmpdir()` 隔离副本执行 `runDailyUpdate({ simulateFailSource: "Federal Register API (CMS/FDA)" })` | 页面/数据明确标注失败源缺口，其余 4 个正常来源数据保留，且不推进 `last_full_success_et` | `status=partial_failure`, `events=21`, `last_full_success=2026-11-30T18:00:00-05:00` 未前移, `gap_summary` 明确列出 `Federal Register API (CMS/FDA)` | **PASS** |
| **4. 日程验收** | 检查仓库 `.github/workflows/weekday-morning-update.yml`、`gh run view 46697138661` 与 `gh api .../workflows` | 已交付支持美东冬/夏令时（DST-aware `06:15 ET`）的周一至周五配置；更新流程已实跑一次成功；长期云端日程保持关闭 | `manual_run_conclusion=success (id=46697138661)`, `workflow_state=disabled_manually`（更新流程已实跑=`true`，云端日程已启用=`false`） | **PASS** |

---

## 二、日常模型与省 Token 实测明细

- **访客浏览 / 搜索 / 筛选 / 生成简报**：纯前端静态计算，**消耗 `0` 个模型 Token**。
- **日常更新管线（`pipeline/daily_update.mjs`）**：
  - **确定性前置步骤（0 Token）**：对 `Federal Register API`、`CMS Newsroom`、`FDA Press`、`FDA Novel 2026`、`UHC Medicare 2027 Formulary` 先行抓取并计算 SHA-256 哈希；去重、日期算术和公开 JSON 同步全程由普通程序完成。
  - **“来源没有变化”实测（`RUN-1796144133221` & `RUN-1796144170570`）**：
    - `model`：`none (skipped)`
    - `reasoning_effort`：`none`
    - `calls`：`0` / `input_tokens`：`0` / `output_tokens`：`0`
    - `skipped_steps`：`diff_extraction`、`lightweight_llm_verification`、`brief_regeneration` 及哈希未变的各来源索引读取。
  - **文字核验策略**：代码配置 `gemini-2.5-flash-lite`（`thinkingBudget: 0` 低推理强度，仅送审变更摘要片段）；当前云端与本地未配置 `GEMINI_API_KEY` 时，自动降级为确定性规则引擎（`calls: 0`、`0` Token，复杂事项标为待核实），不升级高强度模型。

---

## 三、双固定快照与回归验证

- **R01 回归测试（`node tests/run_pipeline_tests.mjs`）**：`TEST-1`、`TEST-2`、`TEST-6` 全部 **PASS**。
- **线上双快照切换验证（`R02-SNAPSHOTS-UI`）**：在线上生产地址切换 `R02 (2026-12-01T11:30:00-05:00)` 与 `R01 (2026-12-01T07:00:00-05:00)`，确认 `R01` 保持 `07:00 ET` 截止与 `0` 今日新闻，`R02` 展示 `07:00–11:30 ET` 新增的 `EVT-2026-019`、`020`、`021`。

---

## 四、线上生产实测截图（`qa/screenshots_r02/`）

- `01_prod_mobile_home.png`：手机端 `390px` 首屏（含「今天最值得看哪一件事」头条卡片、4 项新鲜度指标、缺口说明与底部固定导航）
- `02_prod_mobile_detail.png`：手机端 `EVT-2026-019` 详情页（旧→新状态对比与 0 溢出布局）
- `03_prod_mobile_basket.png`：手机端「简报篮」弹窗与一键复制成功状态
- `04_prod_desktop_home.png`：桌面端生产主页
- `05_prod_desktop_token_ledger.png`：桌面端「更新日志与 Token 账本」（展示 GitHub Actions 云端实跑记录与 0 Token 跳过步骤）
