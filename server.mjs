/**
 * AccessPulse US — Private Local Workbench Server
 * Binds strictly to 127.0.0.1 and enforces owner-only access via a local
 * secret key (cookie or X-Access-Key header). Unauthorized requests receive 401.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  DB_PATH,
  SNAPSHOT_PATH,
  loadDb,
  restoreFrozenSnapshot,
  runLiveRollingCheck,
  toETTimestamp,
} from './pipeline/ingest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const KEY_FILE = path.join(__dirname, '.access_key');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);

function getOrCreateAccessKey() {
  if (process.env.ACCESSPULSE_KEY) return process.env.ACCESSPULSE_KEY;
  if (fs.existsSync(KEY_FILE)) {
    return fs.readFileSync(KEY_FILE, 'utf8').trim();
  }
  const key = crypto.randomBytes(18).toString('hex');
  fs.writeFileSync(KEY_FILE, key + '\n', { mode: 0o600 });
  return key;
}

const ACCESS_KEY = getOrCreateAccessKey();
const SESSION_TOKEN = crypto.createHmac('sha256', ACCESS_KEY).update('accesspulse-owner-session').digest('hex');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.csv': 'text/csv; charset=utf-8',
};

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function isAuthorized(req, urlObj) {
  const headerKey = req.headers['x-access-key'];
  if (typeof headerKey === 'string' && safeEqual(headerKey, ACCESS_KEY)) return true;
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.ap_session && safeEqual(cookies.ap_session, SESSION_TOKEN)) return true;
  const queryKey = urlObj.searchParams.get('key');
  if (queryKey && safeEqual(queryKey, ACCESS_KEY)) return true;
  return false;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function sendLoginPage(res, errorMsg = '') {
  res.writeHead(401, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AccessPulse US — 私密工作台访问验证</title>
  <style>
    body{font-family:Inter,system-ui,-apple-system,sans-serif;background:#0b1220;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}
    .card{max-width:440px;width:100%;background:#111b2e;border:1px solid #24324d;border-radius:14px;padding:28px;box-shadow:0 20px 50px rgba(0,0,0,.45)}
    h1{font-size:1.25rem;margin:0 0 8px;color:#f8fafc}
    p{font-size:.9rem;line-height:1.5;color:#94a3b8;margin:0 0 18px}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#172554;color:#93c5fd;font-size:.75rem;font-weight:600;margin-bottom:12px}
    input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#f8fafc;font-size:.95rem;margin-bottom:12px}
    button{width:100%;padding:11px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:600;font-size:.95rem;cursor:pointer}
    button:hover{background:#1d4ed8}
    .err{color:#fca5a5;font-size:.85rem;margin-bottom:12px}
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">PRIVATE OWNER WORKBENCH · 401</span>
    <h1>AccessPulse US｜私密访问控制</h1>
    <p>本工作台仅限所有者本人访问（绑定 127.0.0.1）。请使用启动终端打印的专属访问链接或输入本地 <code>.access_key</code>。</p>
    ${errorMsg ? `<div class="err">${errorMsg}</div>` : ''}
    <form method="GET" action="/">
      <input type="password" name="key" placeholder="输入访问密钥 (access key)" required autocomplete="current-password" />
      <button type="submit">验证并进入工作台</button>
    </form>
  </main>
</body>
</html>`);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = urlObj.pathname;

    if (pathname === '/health') {
      return sendJson(res, 200, { ok: true, auth: 'owner_key_required', host: HOST });
    }

    // Handle ?key=... sign-in and redirect cleanly without leaking key in browser URL
    const queryKey = urlObj.searchParams.get('key');
    if (queryKey) {
      if (safeEqual(queryKey, ACCESS_KEY)) {
        res.writeHead(302, {
          'Set-Cookie': `ap_session=${SESSION_TOKEN}; HttpOnly; SameSite=Strict; Path=/`,
          Location: pathname === '/' ? '/' : pathname,
        });
        return res.end();
      }
      return sendLoginPage(res, '访问密钥无效，请核对本机 .access_key。');
    }

    if (!isAuthorized(req, urlObj)) {
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 401, { error: 'Unauthorized: owner access key or session required' });
      }
      return sendLoginPage(res);
    }

    // API Routes
    if (req.method === 'GET' && pathname === '/api/workbench') {
      const db = loadDb(DB_PATH);
      const isFrozen = fs.existsSync(SNAPSHOT_PATH) && db.meta?.last_run_et === '2026-12-01T07:00:00-05:00';
      return sendJson(res, 200, {
        ...db,
        server_info: {
          private_host: HOST,
          auth_mode: 'owner_local_key_cookie',
          is_frozen_snapshot: isFrozen,
          server_time_et: toETTimestamp(new Date()),
        },
      });
    }

    if (req.method === 'POST' && pathname === '/api/pipeline/run') {
      let body = '';
      for await (const chunk of req) body += chunk;
      let parsed = {};
      try {
        parsed = body ? JSON.parse(body) : {};
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON body' });
      }
      if (parsed.mode === 'restore_snapshot') {
        const snap = restoreFrozenSnapshot(DB_PATH);
        return sendJson(res, 200, { ok: true, mode: 'restore_snapshot', meta: snap.meta, runs: snap.pipeline_runs });
      }
      if (parsed.mode === 'live') {
        const run = await runLiveRollingCheck({ dbPath: DB_PATH });
        return sendJson(res, 200, { ok: true, mode: 'live', run });
      }
      return sendJson(res, 400, { error: 'Unsupported mode; use live or restore_snapshot' });
    }

    if (req.method === 'GET' && pathname === '/api/export/events.csv') {
      const csvPath = path.join(DATA_DIR, 'events.csv');
      if (!fs.existsSync(csvPath)) return sendJson(res, 404, { error: 'events.csv not found' });
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="accesspulse_events.csv"',
      });
      return fs.createReadStream(csvPath).pipe(res);
    }

    // Serve built frontend static files
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    let filePath = path.join(DIST_DIR, rel);
    if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Frontend build not found in dist/. Run `npm run build` first.');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    return fs.createReadStream(filePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`\nAccessPulse US private server running at http://${HOST}:${PORT}/`);
    console.log(`Owner Private Access URL: http://${HOST}:${PORT}/?key=${ACCESS_KEY}`);
    console.log(`(Key stored locally in ${KEY_FILE}; never share or commit this file.)\n`);
  });
}
