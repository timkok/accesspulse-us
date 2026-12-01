# AccessPulse US｜Round 02 — START_HERE

- **免登录手机公开链接**：https://timkok.github.io/accesspulse-us/
- **最近核验时间**：`2026-12-01T11:56:09-05:00`（云端实跑 `github_actions_morning`；最近完整核查 `2026-12-01T11:55:31-05:00`；`R02` 验收快照截止 `2026-12-01 11:30 ET`；保留 `R01` 历史快照 `2026-12-01 07:00 ET`）
- **今天最值得点开的一条真实变化（`EVT-2026-019`）**：今日上午 `11:26:57 ET` UnitedHealthcare 更新 2027 年 Medicare Advantage（Non-SNP/D-SNP/C-SNP）及 Standalone PDP 处方目录剔除清单（`2027-01-01` 生效）：移出 `Tysabri`（改推生物类似药 `Tyruko`）、先发 Prolia/Xgeva 生物类似药 `Jubbonti`/`Wyost`（改推互换生物类似药 `Conexxence`/`Stoboclo` 与 `Bomyntra`/`Osenvelt`）、`Qulipta`（改推 `Nurtec`/`Ubrelvy`）等 10 项药物；在网站首页头条卡片点开即可直达 UHC 原文表并一键加入「简报篮」。
- **云端日程是否已启用**：**尚未启用长期日程（`云端日程已启用: false`，workflow 状态为 `disabled_manually`）**；**更新流程已实跑一次成功**（GitHub Actions Run `46697138661`，`conclusion=success`）。遵照评测要求，仅在您明确指定生产候选后启用（命令：`gh workflow enable weekday-morning-update.yml`）。

---

## 相对 R01 的核心改进与当前限制

1. **主要改进**：
   - **免登录手机可用**：部署至 HTTPS 静态公开站点（GitHub Pages），访客手机/桌面浏览器直接打开即可阅读、筛选、查原文、切换双快照（R01 07:00 ET / R02 11:30 ET / 滚动版），**0 登录、0 安装、0 模型 Token**；写入与发布权限仅限仓库所有者与 CI 凭据，匿名 `POST` 被拒绝（HTTP 405）。
   - **2 分钟晨报路径优化**：首页顶部新增「今天最值得看哪一件事」头条卡片（旧状态 → 新状态、影响产品/计划、为什么现在看）、手机底部固定 5 键导航与多事件「简报篮」（支持主管简报与 Rutgers MBA 笔记一键复制）。
   - **R02 增量核验与省 Token 流水线**：补充 `12/01 07:00–11:30 ET` 增量（UHC 2027 MA/PDP 剔除、UHC 12/15 转诊简化、Gilead Biktarvy 12/01 优先审评及精确时刻不确定性标注、Capricor 16:30 ET 会期确认）；日常运行先做 SHA-256 哈希比对，来源无变化跳过模型核验（`0` 调用、`0` Token），仅对变更片段按需启用轻量模型（`gemini-2.5-flash-lite`, `thinkingBudget=0`）或确定性规则引擎，并交付 DST 感知的周一至周五 `06:15 ET` 云端调度文件。
2. **当前限制**：
   - 云端 GitHub Actions 运行机房 IP 请求 `fda.gov`（Press Announcements 与 Novel Drug Approvals 2026）返回 `HTTP 404`（本机 macOS 可直读 `200`），已于页面「仍有缺口范围」与「更新日志」如实披露，不影响 Federal Register API、CMS 与 UHC 正常核查。
   - 当前仓库尚未配置 `GEMINI_API_KEY` Secret，因此实跑的云端与本地增量更新自动走确定性规则引擎（`0` 模型 Token）；如后续指定为生产候选并写入该 Secret，可立即启用 `gemini-2.5-flash-lite`（低强度）文本核验。

---

## 交付物清单（本 R02 Drive 子文件夹）

| 文件 / 目录 | 说明 | 路径 |
| :--- | :--- | :--- |
| **运行身份与参数清单** | 含日常模型策略、Token 账本、日程与权限核验 | [`run_manifest.json`](./run_manifest.json) |
| **完整可恢复源码快照** | 前端、私密/公开双模式、增量脚本、GitHub Actions 调度 YAML 与 QA 脚本 | [`source.zip`](./source.zip) |
| **双快照与开放数据** | R01 07:00 ET 快照、R02 11:30 ET 快照、滚动库、哈希表与 CSV 导出 | [`data/`](./data/) |
| **R02 验收报告与实测截图** | 手机匿名/真实更新/隔离失败/日程验收实测记录与线上截图 | [`qa/R02_QA_REPORT.md`](./qa/R02_QA_REPORT.md) |
