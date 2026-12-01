# AccessPulse US — 美国制药商业情报工作台

服务于美国 Market Access、Payer Coverage、Pricing & Reimbursement 与 Rutgers MBA（Pharmaceutical Management & Marketing）场景的交互式商业情报工作台。

## 技术栈
- **前端**：React 19 + TypeScript + Vite 6（响应式桌面/移动端布局、全键盘无障碍交互）
- **后端与私密访问控制**：Node.js 原生 HTTP 服务（`server.mjs`），默认绑定 `127.0.0.1:4173`，采用本地 `.access_key` + `HttpOnly; SameSite=Strict` 会话 Cookie 控制，未授权返回 `401`。
- **数据采集与对账管道**：`pipeline/ingest.mjs`（支持美东时间窗口校验、重复报道归并、实质更新与历史补录隔离、部分失败降级、实时 Federal Register API 滚动抓取与冻结快照恢复）。

## 本地启动与测试
```bash
npm install
npm run build
npm start
```

运行隔离测试套件：
```bash
node tests/run_pipeline_tests.mjs
python3 tests/run_e2e_playwright.py
```
