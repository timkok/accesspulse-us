# AccessPulse US｜美国制药商业情报工作台 — START_HERE

> **研究基准截止时点**：`2026-12-01 07:00 America/New_York`（近 7 天窗口：`2026-11-25` 至 `2026-12-01 07:00 ET`，12/1 标为当日部分覆盖；保留冻结快照 `data/snapshots/snapshot_2026-12-01_0700ET.json` 并支持美东实时滚动更新）  
> **私密访问状态**：仅本地私密运行（默认绑定 `127.0.0.1:4173`，需 `.access_key` / 会话 Cookie；未公开发布至公网）

---

## 1. 最短本地启动与私密访问路径（3 步）

```bash
# 1) 解压 source.zip 后进入目录并安装依赖（Node >= 20, Python >= 3.10 可选）
npm install

# 2) 构建前端资源
npm run build

# 3) 启动私密本地服务（终端将打印带本人访问密钥的一次性登录 URL）
npm start
# 示例输出：Owner Private Access URL: http://127.0.0.1:4173/?key=<your-local-key>
```

- **权限控制说明**：未携带有效 `.access_key` 或 `HttpOnly` 会话 Cookie 访问 `/` 与 `/api/*` 均返回 `HTTP 401`。本运行未将站点部署到公网云托管，以严格遵守私密访问要求。
- **实时更新入口**：在页面顶部点击「运行实时滚动抓取」，或运行 `npm run ingest:check`；随时可点击「恢复 12/1 07:00 ET 快照」或运行 `npm run ingest:restore` 回到评测基准状态。

---

## 2. 一条真实事件完整演示（发现变化 → 解释影响 → 定位原文 → 提取简报）

以 **`EVT-2026-015`｜CY 2027 Medicare OPPS（340B 按 ASP-28% 支付 + 肉毒毒素 PA 扩围）** 为例：
1. **发现变化**：在首页「3. 接下来哪些政策需要准备？」或「90天政策时间轴」中定位 **2027-01-01 生效** 的 `CMS-1850-FC`（91 FR 70284）。对比 2022–2026 年恢复的 `ASP + 6%` 基线，CMS 在收集医院采购成本调查（ODACS）后，对非豁免 340B 医院门诊药物重新定案降幅。
2. **避坑与商业影响（最易误读点）**：媒体与早先摘要常误写草案提出的 `ASP - 33.4%`，但核对联邦公报最终规则 **Section V.C.3** 确认 CMS **最终定案为 `ASP - 28%`**（取消 +6% 加价，修订 42 CFR 419.41(d)&(k)），且明确豁免乡村 SCH、儿童医院与 PPS 豁免肿瘤医院；同时 Section XIX 扩大 OPD 肉毒毒素注射 PA。Market Access 不可将 `ASP - 28%` 外推至诊所 Part B 渠道或豁免肿瘤医院。
3. **定位原文**：打开详情页「逐项主张与原文定位核验」表，直接点击 `https://www.federalregister.gov/documents/2026/11/06/2026-22739/...` 对应 `91 FR 70284, Sections V.B.6, V.C.3, V.C.8, XIX`。
4. **提取简报**：详情页底部切换「主管 2 分钟简报」或「Rutgers MBA 案例笔记」，点击「复制文本」即可带走含日期精度、事实/推断标注及外部链接的简报。

*(另一推荐实操：`EVT-2026-006` 追踪 CMS 11/23 公布 IPAY 2028 13 药 MFP 与 11/25 官方 CSV 披露 `Janumet/Ofev/Pomalyst` 将于 2027-12-31 退选的实质更新。)*

---

## 3. 本次交付物目录索引（本 Drive 子文件夹内）

| 文件 / 目录 | 说明 | 相对路径 |
| :--- | :--- | :--- |
| **运行身份与参数清单** | 模型、平台、模式、推理强度、工具、时间及权限核验（已脱敏） | [`run_manifest.json`](./run_manifest.json) |
| **完整可恢复源码快照** | React + Vite + TypeScript 前端、Node 私密服务、采集管道与测试脚本（已排除 `node_modules`、`dist`、`.access_key`） | [`source.zip`](./source.zip) |
| **正式数据快照与开放导出** | 事件（JSON/CSV）、主张与原文定位（JSON/CSV）、CMS MFP 31 药汇总（JSON/CSV）、运行日志及 `2026-12-01 07:00 ET` 冻结快照 | [`data/`](./data/) |
| **验收测试报告与截图证据** | 测试项 ①–⑦ 的完整输入/预期/实测记录及桌面/手机/详情截图 | [`qa/QA_TEST_REPORT.md`](./qa/QA_TEST_REPORT.md) |
