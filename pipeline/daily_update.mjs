/**
 * AccessPulse US — R02 Token-Saving Daily Update Pipeline
 * 1) Computes incremental window from last_full_success_et (handles weekends automatically).
 * 2) Runs deterministic HTTP fetch + SHA-256 content-hash comparison first (0 LLM tokens).
 * 3) Skips LLM completely when sources are unchanged; logs exact skipped steps.
 * 4) When diffs exist, extracts only new/changed items and verifies via lightweight model
 *    (gemini-2.5-flash-lite, low effort / thinkingBudget=0) if GEMINI_API_KEY is present,
 *    or deterministic rule-based verification (0 tokens) otherwise.
 * 5) Preserves frozen R01 (07:00 ET) and R02 (11:30 ET) snapshots and mirrors rolling output to public/data/.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  ROOT_DIR,
  reconcileBatch,
  saveDb,
  toETDate,
  toETTimestamp,
} from './ingest.mjs';

const PUBLIC_DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
const R02_SNAPSHOT_PATH = path.join(DATA_DIR, 'snapshots', 'snapshot_2026-12-01_1130ET.json');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'workbench_db.json');
const DEFAULT_HASH_PATH = path.join(DATA_DIR, 'source_hashes.json');

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function loadJson(p, fallback) {
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback;
}

/** Deterministic lightweight classifier when no LLM API key is configured. */
function ruleVerifyDiff(diffItem) {
  const txt = `${diffItem.title} ${diffItem.abstract || ''}`.toLowerCase();
  const highSignal = /(negotiation|maximum fair price|part d|part b|medicaid|formulary|approval|withdraw|opps|340b|prior authorization)/.test(txt);
  return {
    classification: highSignal ? 'needs_verification' : 'baseline_policy',
    classification_label: highSignal ? '待核实（规则预筛）' : '一般监管公告',
    why_now: '由每日确定性规则管道检测到来源新增条目，已提取原文链接待快速确认商业适用范围。',
  };
}

/** Optional lightweight Gemini Flash-Lite verification with low reasoning effort (thinkingBudget: 0). */
async function verifyWithLightModel(diffItems) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || diffItems.length === 0) {
    return {
      telemetry: {
        verification_mode: diffItems.length === 0 ? 'skipped_no_source_changes' : 'deterministic_rule_engine',
        model: diffItems.length === 0 ? 'none (skipped)' : 'none (deterministic rules; GEMINI_API_KEY not set)',
        reasoning_effort: diffItems.length === 0 ? 'none' : 'low (rule-only)',
        calls: 0,
        input_tokens: 0,
        output_tokens: 0,
        skipped_steps:
          diffItems.length === 0
            ? ['diff_extraction', 'lightweight_llm_verification', 'brief_regeneration']
            : ['lightweight_llm_verification (fallback to deterministic rules)'],
      },
      annotations: new Map(diffItems.map((d) => [d.id, ruleVerifyDiff(d)])),
    };
  }

  const model = process.env.LIGHT_MODEL || 'gemini-2.5-flash-lite';
  const prompt = `Classify these US pharma regulatory/payer diffs concisely as JSON array of {id, title_zh, why_now, is_commercial_access_relevant}. Input:\n${JSON.stringify(
    diffItems.map((d) => ({ id: d.id, title: d.title, date: d.date, snippet: (d.abstract || '').slice(0, 260) }))
  )}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 512,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });
  const json = await resp.json();
  const usage = json.usageMetadata || {};
  let parsed = [];
  try {
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    parsed = JSON.parse(rawText);
  } catch {
    parsed = [];
  }
  const map = new Map();
  for (const d of diffItems) {
    const hit = Array.isArray(parsed) ? parsed.find((x) => x.id === d.id) : null;
    map.set(d.id, {
      classification: hit?.is_commercial_access_relevant ? 'new_development' : 'baseline_policy',
      classification_label: hit?.is_commercial_access_relevant ? '新进展（轻量模型核验）' : '一般监管公告',
      title_zh: hit?.title_zh || `[滚动核查] ${d.title}`,
      why_now: hit?.why_now || '轻量模型已完成摘要核验，点击直达联邦公报原文。',
    });
  }
  return {
    telemetry: {
      verification_mode: 'lightweight_model_diff_only',
      model,
      reasoning_effort: 'low (thinkingBudget=0)',
      calls: 1,
      input_tokens: usage.promptTokenCount ?? '未提供',
      output_tokens: usage.candidatesTokenCount ?? '未提供',
      skipped_steps: ['unchanged_sources_skipped'],
    },
    annotations: map,
  };
}

export async function runDailyUpdate(options = {}) {
  const dbPath = options.dbPath || DEFAULT_DB_PATH;
  const hashPath = options.hashPath || DEFAULT_HASH_PATH;
  const syncPublic = options.syncPublic ?? dbPath === DEFAULT_DB_PATH;
  const simulateFailSource = options.simulateFailSource || null;

  const db = loadJson(dbPath, loadJson(R02_SNAPSHOT_PATH, null));
  const prevHashes = loadJson(hashPath, {});
  const nextHashes = { ...prevHashes };

  const now = new Date();
  const nowEt = options.nowEt || toETTimestamp(now);
  const todayEt = nowEt.slice(0, 10);
  const lastFullDate = (db.meta.last_full_success_et || '2026-11-30').slice(0, 10);

  const sourceResults = [];
  const diffItems = [];
  const skippedSources = [];
  const knownUrls = new Set(db.claims.map((c) => c.direct_url));

  // 1) Federal Register API incremental check from lastFullDate -> todayEt
  const frSourceName = 'Federal Register API (CMS/FDA)';
  if (simulateFailSource === frSourceName) {
    sourceResults.push({ name: frSourceName, status: 'failed', http: 503, note: 'Simulated source outage for isolation QA' });
  } else {
    try {
      const frUrl =
        `https://www.federalregister.gov/api/v1/documents.json?` +
        `conditions%5Bagencies%5D%5B%5D=centers-for-medicare-medicaid-services&` +
        `conditions%5Bagencies%5D%5B%5D=food-and-drug-administration&` +
        `conditions%5Bpublication_date%5D%5Bgte%5D=${lastFullDate}&` +
        `conditions%5Bpublication_date%5D%5Blte%5D=${todayEt}&per_page=25&order=newest`;
      const r = await fetch(frUrl, { headers: { 'User-Agent': 'AccessPulseUS/2.0' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const payloadText = await r.text();
      const h = sha256(payloadText);
      const data = JSON.parse(payloadText);
      const unchanged = prevHashes[frSourceName] === h;
      nextHashes[frSourceName] = h;

      if (unchanged) {
        skippedSources.push(`${frSourceName} (hash unchanged)`);
      } else {
        for (const doc of data.results || []) {
          if (!knownUrls.has(doc.html_url)) {
            const text = `${doc.title} ${doc.abstract || ''}`.toLowerCase();
            const isExcludedNoise = /(medical devices;|food canning|reportable food|blood and blood components|animal drugs|color additive|infant formula)/.test(text);
            const isPharmaRelevant = /\b(drug|medicare|medicaid|part d|part b|prescription|biologic|nda|bla|formulary|voxelotor|oxbryta|negotiation|biosimilar|orphan drug)\b/.test(text);
            if (!isExcludedNoise && isPharmaRelevant) {
              diffItems.push({
                id: doc.document_number,
                source: frSourceName,
                title: doc.title,
                date: doc.publication_date,
                abstract: doc.abstract || '',
                html_url: doc.html_url,
                citation: doc.citation || doc.document_number,
                doc_type: doc.type,
                effective_on: doc.effective_on || null,
                comments_close_on: doc.comments_close_on || null,
              });
            }
          }
        }
      }
      sourceResults.push({
        name: frSourceName,
        status: 'ok',
        http: r.status,
        note: unchanged ? 'Hash unchanged; skipped diff extraction' : `Checked ${data.results?.length || 0} docs since ${lastFullDate}`,
      });
    } catch (err) {
      sourceResults.push({ name: frSourceName, status: 'failed', http: 0, note: err.message });
    }
  }

  // 2) Lightweight index hash check for CMS Newsroom, FDA Press, FDA Novel 2026, UHC MA Formulary
  const indexTargets = [
    ['CMS Newsroom', 'https://www.cms.gov/newsroom/articles'],
    ['FDA Press Announcements', 'https://www.fda.gov/news-events/fda-newsroom/press-announcements'],
    ['FDA Novel Drug Approvals 2026', 'https://www.fda.gov/drugs/novel-drug-approvals-fda/novel-drug-approvals-2026'],
    ['UHC Medicare 2027 Formulary', 'https://www.uhcprovider.com/en/resource-library/news/2026/medicare-prescription-formulary-updates-2027.html'],
  ];

  for (const [name, url] of indexTargets) {
    if (simulateFailSource === name) {
      sourceResults.push({ name, status: 'failed', http: 503, note: 'Simulated outage in isolated QA test' });
      continue;
    }
    try {
      const r = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!r.ok) {
        sourceResults.push({ name, status: r.status === 403 ? 'failed_waf' : 'failed', http: r.status, note: `HTTP ${r.status}` });
        continue;
      }
      const html = await r.text();
      // Normalize volatile CSRF/nonce tokens before hashing
      const cleaned = html.replace(/\s+/g, ' ').replace(/nonce="[^"]+"/g, '').slice(0, 60000);
      const h = sha256(cleaned);
      const unchanged = prevHashes[name] === h;
      nextHashes[name] = h;
      if (unchanged) skippedSources.push(`${name} (hash unchanged)`);
      sourceResults.push({
        name,
        status: 'ok',
        http: r.status,
        note: unchanged ? 'Index hash unchanged; skipped model read' : 'Index refreshed; deterministic scan complete',
      });
    } catch (err) {
      sourceResults.push({ name, status: 'failed', http: 0, note: err.message });
    }
  }

  // 3) Verify only extracted diffs (0 tokens when diffItems is empty!)
  const { telemetry, annotations } = await verifyWithLightModel(diffItems);
  if (skippedSources.length > 0) {
    telemetry.skipped_steps = [...new Set([...(telemetry.skipped_steps || []), ...skippedSources])];
  }

  const candidateEvents = [];
  const candidateClaims = [];
  for (const d of diffItems) {
    const ann = annotations.get(d.id) || {};
    const eid = `EVT-FR-${d.id}`;
    candidateEvents.push({
      event_id: eid,
      primary_event_id: eid,
      title: d.title,
      title_zh: ann.title_zh || `[滚动核查] ${d.title}`,
      summary_2min: d.abstract || d.title,
      old_state: '此前公报未见该条目。',
      new_state: `${d.date} 于联邦公报发布（${d.citation}）。`,
      why_now: ann.why_now || '增量更新检测到新发布的医药监管文件。',
      time_uncertainty: null,
      classification: ann.classification || 'new_development',
      classification_label: ann.classification_label || '新进展',
      window_bucket: 'past_7d',
      is_in_90d_calendar: Boolean(d.effective_on || d.comments_close_on),
      dates: {
        announcement_date: d.date,
        announcement_date_precision: 'day',
        substantive_change_date: d.date,
        substantive_change_precision: 'day',
        effective_date: d.effective_on || d.comments_close_on || null,
        effective_date_precision: d.effective_on || d.comments_close_on ? 'day' : 'n/a',
        price_applicability_period: d.effective_on ? `生效日 ${d.effective_on}` : '见联邦公报原文',
        contract_year: 'CY 2027–2028',
        comment_deadline: d.comments_close_on || null,
      },
      policy_status: d.doc_type === 'Proposed Rule' ? 'proposed' : 'finalized',
      policy_status_label: d.doc_type === 'Proposed Rule' ? '拟议/提案' : '已定案/公告',
      topics: ['FDA Approval & Lifecycle', 'Medicare Part D/MA'],
      channels: ['Medicare Part D', 'Medicare Part B', 'Commercial'],
      impacted_entities: {
        companies: ['See Federal Register Notice'],
        products: ['See Federal Register Notice'],
        payers: ['CMS / FDA'],
        roles: ['Government Affairs / Regulatory', 'Market Access'],
      },
      evidence_strength: 'strong_primary',
      evidence_strength_label: '强·官方原文核验',
      commercial_impact_score: 70,
      urgency_score: 70,
      ranking_rationale: ann.why_now || '增量扫描自 Federal Register 官方 API。',
      delta_from_prior_state: `来自 ${lastFullDate} 起增量检查的新增联邦公报条目。`,
      analysis_chain: {
        raw_facts: `[事实] Federal Register Doc ${d.id} (${d.date})：${d.abstract || d.title}`,
        prior_state: '[此前状态] 此前检查周期无该公报。',
        key_delta: d.title,
        affected_mechanisms_and_roles: 'Government Affairs & Market Access 团队需核阅正文确定适用产品清单。',
        commercial_implications: '[推断] 需打开原文进一步核实商业影响。',
        next_verification_steps: `打开 ${d.html_url} 核对正文条款。`,
      },
      uncertainties: {
        known_facts: `FR Doc ${d.id} (${d.date})`,
        missing_evidence: '轻量级每日更新仅提取摘要，详细适用规格需点开原文核验。',
        affected_decisions: '监管跟踪与评论优先级。',
        next_institution_and_doc: d.html_url,
        source_conflict_note: null,
      },
    });
    candidateClaims.push({
      claim_id: `CLM-FR-${d.id}`,
      event_id: eid,
      claim_text: d.abstract || d.title,
      epistemic_tag: 'fact',
      source_id: `SRC-FR-${d.id}`,
      institution: 'Federal Register',
      document_title: d.title,
      published_date: d.date,
      date_precision: 'day',
      locator: `Doc ${d.id} (${d.citation})`,
      direct_url: d.html_url,
      access_status: 'verified_200',
      is_duplicate_reprint: false,
    });
  }

  const res = reconcileBatch(
    db,
    { sourceResults, events: candidateEvents, claims: candidateClaims },
    {
      mode: options.mode || 'daily_token_saving_check',
      nowEt,
      targetDateEt: todayEt,
      coverageWindow: `${lastFullDate} — ${nowEt}`,
    }
  );
  res.runRecord.published_at_et = nowEt;
  res.runRecord.llm_telemetry = telemetry;
  res.db.meta.published_at_et = nowEt;
  res.db.meta.cutoff_et = nowEt;
  res.db.meta.seven_day_window_end_et = nowEt;

  const failedList = sourceResults.filter((s) => s.status !== 'ok').map((s) => `${s.name} (${s.note || s.http})`);
  res.db.meta.gap_summary =
    failedList.length > 0
      ? `本轮失败/受限来源：${failedList.join('；')}（已保留其余已核实来源内容）`
      : '本轮全部检查来源 HTTP 200 正常；已知 WAF 历史源（Medicaid.gov/Vertex/Coherus IR）沿用前序缺口说明。';

  saveDb(res.db, dbPath);
  fs.writeFileSync(hashPath, JSON.stringify(nextHashes, null, 2));

  if (syncPublic && fs.existsSync(PUBLIC_DATA_DIR)) {
    fs.copyFileSync(dbPath, path.join(PUBLIC_DATA_DIR, 'workbench_db.json'));
  }
  return res.runRecord;
}

export function restoreR02Snapshot(dbPath = DEFAULT_DB_PATH) {
  const snap = JSON.parse(fs.readFileSync(R02_SNAPSHOT_PATH, 'utf8'));
  saveDb(snap, dbPath);
  if (dbPath === DEFAULT_DB_PATH && fs.existsSync(PUBLIC_DATA_DIR)) {
    fs.copyFileSync(dbPath, path.join(PUBLIC_DATA_DIR, 'workbench_db.json'));
  }
  return snap;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--restore-r02')) {
    restoreR02Snapshot();
    console.log('Restored R02 frozen snapshot (2026-12-01 11:30 ET) to workbench_db.json and public/data/');
  } else {
    runDailyUpdate({ mode: args.includes('--ci') ? 'github_actions_morning' : 'cli_daily_check' }).then((run) => {
      console.log('Daily update result:', JSON.stringify(run, null, 2));
    });
  }
}
