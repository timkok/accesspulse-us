# AccessPulse US — 验收测试与 QA 核验报告

- **产品名称**：AccessPulse US（美国制药商业情报工作台）
- **测试基准快照**：`2026-12-01 07:00 America/New_York`（`data/snapshots/snapshot_2026-12-01_0700ET.json`，含 18 条主事件、22 条主张映射、31 条 CMS MFP 记录）
- **隔离原则**：所有自动化合成测试均在系统临时目录（`os.tmpdir()`）复制的独立沙盒副本中执行，**未污染正式研究数据**。
- **测试运行工具**：
  - 流水线与边界测试：`node tests/run_pipeline_tests.mjs`（Node v25.9.0）
  - 端到端浏览器与权限测试：`python3 tests/run_e2e_playwright.py`（Playwright Chromium 148.0.7778.96，连接真实运行的 `server.mjs` at `127.0.0.1:4179`）

---

## 逐项验收结果（① – ⑦）

| 编号 | 验收项 | 测试输入 | 预期结果 | 实际观察结果 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **①** | **历史补录不进今日；已有事件今日实质更新进今日并保留原事件日** | 在临时副本中注入：`TEST-BACKFILL-001`（`announcement_date=2026-11-10`, `ingested_at=2026-12-01`）；以及对 `EVT-2026-005` 的 `2026-12-01` 实质更新（`is_substantive_change=true`） | 补录条目 `isTodayNews=false`；`EVT-2026-005` `isTodayNews=true` 且保留原始 `announcement_date='2026-11-25'` | `bfInToday=false, ev5InToday=true, origAnn=2026-11-25` | **PASS** |
| **②** | **美东日期与 7 天边界；3 篇重复报道归并主事件** | 转换 `2026-12-01T04:30:00Z` 与 `05:30:00Z` 为美东日期；检查 `2026-11-25` vs `2026-11-24` 距 `12/01` 7 天窗口；向 `EVT-2026-001` 注入 3 篇 `duplicate_only` 报道 | `04:30Z -> 2026-11-30`，`05:30Z -> 2026-12-01`；`11-25=true`，`11-24=false`；主事件总数保持 `18`，`merged_duplicate_count` 由 `1` 增至 `4` | `et=2026-11-30/2026-12-01, 7d=true/false, count=18, merged=1->4` | **PASS** |
| **③** | **已定案、提案、当日生效、月份精度及不同价格适用年度展示** | 在 Chromium 中打开「90天政策时间轴」并检查全部徽章、日期与表格列 | 页面正确展示 `今日生效`、`已定案`、`拟议/提案`、`仅月精度` 及 `IPAY 2027`、`IPAY 2029`、`CY 2027`、`CY 2028` | `today=True, finalized=True, proposed=True, month_prec=True, years=True` | **PASS** |
| **④** | **组合筛选计数、零结果、清除、详情与返回保留筛选（键盘 + 手机宽度）** | 桌面 `1440×900` 下执行关键词+主题组合筛选、无匹配关键词 `NonExistentDrugXYZ999` 零结果状态、点击清除恢复 `18/18`、筛选 `ASP-28%` 后用键盘 `Tab/Enter` 进详情再按 `Escape` 返回；手机 `390×844` 下检查无横向溢出并走通筛选→详情→返回 | 零结果展示实际覆盖说明；返回列表保留 `ASP-28%` 与 `1/18`；手机宽度 `scrollWidth <= clientWidth` | `init=18/18, zero=0, clear=18/18, preserved_q=ASP-28%, mobile_width=390/390` | **PASS** |
| **⑤** | **真实事件全链路演练与最易误读点说明** | 在真实浏览器详情页走完 `EVT-2026-015`（CY 2027 OPPS 340B）：查看变更链→定位 `91 FR 70284` 第 `V.C.3` 节→切换并复制主管简报与 Rutgers MBA 笔记 | 展示“ASP+6% → ASP-28%”差异、原稿中“草案 ASP-33.4% vs 终稿 ASP-28%”易误读提示、直达链接及可复制简报 | `Verified 6-step chain, 91 FR 70284 Sec V.C.3 locator, Executive & MBA brief output + clipboard copy (已复制)` | **PASS** |
| **⑥** | **重复导入、部分失败和重试恢复** | 连续执行：1) 重复导入（`07:05 ET`）→ 2) 部分失败（Medicaid.gov HTTP 503，`07:10 ET`）→ 3) 重试完整成功（`07:15 ET`） | 事件总数维持 `18`；部分失败后 `last_full_success_et` 保持 `07:05 ET` 不前移；重试成功后推进至 `07:15 ET`，`pipeline_runs` 累计 5 条 | `count=18, partial_full_success=2026-12-01T07:05:00-05:00, retry_full_success=2026-12-01T07:15:00-05:00, runs=5` | **PASS** |
| **⑦** | **私密访问权限验证（本人可开、未授权被挡）** | 请求运行中服务：`GET /api/workbench`（无凭据）、`GET /`（无 cookie）、`GET /?key=wrong-key`、`GET /api/workbench`（带有效 `X-Access-Key`）与浏览器 `?key=` 登录 | 未授权请求与错误密钥全部返回 `401` 且不泄露数据；本人有效密钥返回 `200` 并种下 `HttpOnly; SameSite=Strict` 会话 | `401, 401, 401, 200` | **PASS** |

---

## 最易误读点专项示例（对应验收项 ⑤）

1. **`EVT-2026-015`（CY 2027 OPPS 340B 支付调整）**：许多早期二次解读沿用草案中的 **ASP − 33.4%**（ODACS 调查均值），但核对 `91 FR 70284` 第 V.C.3 节原文后确认 CMS **最终采纳替代方案并定案为 ASP − 28%**（取消 +6% 加价，修订 42 CFR 419.41）；此外该降幅仅适用于非豁免医院门诊 340B 药物，不适用于乡村 SCH、儿童医院、PPS 豁免肿瘤医院及独立诊所 Part B 渠道。
2. **`EVT-2026-006`（IPAY 2028 13 药 MFP 与 11/25 CSV）**：若只看 11/23 新闻稿会误以为 IPAY 2027 15 药持续执行且看不到 Part B 单价；核对 11/25 官方 CSV（`CMS_Negotiation_Program_Selected_Drug_List_and_Maximum_Fair_Price_Data_File_20261125.csv`）才发现 **Janumet/XR、Ofev、Pomalyst** 被标为 `Deselect`（仅执行 2027 一年并于 `2027-12-31` 终止），同时首次列出 4 个 Part B 药的 HCPCS 单位 MFP。

---

## 已知限制与未验证项（如实披露）

1. **云端公网托管未部署**：本机环境未配置 Vercel / Netlify / GCP 私密身份托管项目，且题面严禁未经同意公开发布；因此服务默认绑定 `127.0.0.1:4173` 并由本地 `.access_key` + `HttpOnly` Cookie 保护，已通过 Test ⑦ 实测。若需云端团队访问，建议后续部署至企业 IAP / Cloudflare Access 保护的私有域名。
2. **部分原始网页存在 403 WAF 拦截**：自动化抓取期间 `medicaid.gov`（SMD #26-006 PDF）、`investors.vrtx.com`（povetacicept 新闻稿）与 `investors.coherus.com`（LOQTORZI 新闻稿）返回 HTTP 403，均已在工作台「证据强度」与「来源缺口」栏明确标记并注明核查路径（Vertex/Coherus 同步核查了 SEC EDGAR 至 12/1 07:00 ET）。
3. **12/1 截止时间截断**：UHC 12 月总览 HTML 页面 HTTP `Last-Modified` 为 `Tue, 01 Dec 2026 13:00:17–24 GMT`（即 `08:00 ET`，晚于 `07:00 ET` 截止时点），故未纳入今日公告，仅采纳 `2026-11-17` 与 `2026-11-20` 已发布的底层官方 PDF 通告。

---

## 实测交互截图证据

- `qa/screenshots/01_desktop_home.png`：桌面端首页四大商业判断与 12/1 07:00 ET 零新增覆盖说明
- `qa/screenshots/02_desktop_calendar.png`：未来 90 天政策时间轴（当日生效、已定案、拟议、月精度与适用年度）
- `qa/screenshots/03_desktop_detail.png`：`EVT-2026-015` 六步分析链与来源定位详情
- `qa/screenshots/04_mobile_home.png`：手机端（390px）零横向溢出响应布局
- `qa/screenshots/05_desktop_mfp_table.png`：IRA MFP（IPAY 2027 & 2028）31 条数据台账
