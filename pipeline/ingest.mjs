/**
 * AccessPulse US — Ingestion, Deduplication & Revision History Pipeline.
 * Enforces America/New_York calendar boundaries, separates announcement date
 * from substantive change date and effective date, merges duplicate reprints
 * under primary events, and tracks full vs. partial-failure run state.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const SNAPSHOT_PATH = path.join(DATA_DIR, 'snapshots', 'snapshot_2026-12-01_0700ET.json');
export const DB_PATH = path.join(DATA_DIR, 'workbench_db.json');

const ET_TIMEZONE = 'America/New_York';

/** Format an ISO timestamp or Date as YYYY-MM-DD in America/New_York. */
export function toETDate(dateInput) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ET_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

/** Format an ISO timestamp or Date as ET ISO-like string YYYY-MM-DDTHH:MM:SS-05:00/-04:00. */
export function toETTimestamp(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ET_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  }).formatToParts(dt);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  const tz = get('timeZoneName').replace('GMT', '') || '-05:00';
  const normTz = /^[+-]\d{1,2}$/.test(tz)
    ? `${tz[0]}${tz.slice(1).padStart(2, '0')}:00`
    : tz;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${normTz}`;
}

/** Compute inclusive day difference (a - b) for YYYY-MM-DD strings. */
export function diffDays(dateA, dateB) {
  if (!dateA || !dateB || dateA.length < 10 || dateB.length < 10) return null;
  const a = Date.UTC(Number(dateA.slice(0, 4)), Number(dateA.slice(5, 7)) - 1, Number(dateA.slice(8, 10)));
  const b = Date.UTC(Number(dateB.slice(0, 4)), Number(dateB.slice(5, 7)) - 1, Number(dateB.slice(8, 10)));
  return Math.round((a - b) / 86400000);
}

/**
 * Determine whether an event qualifies for "Today's News" on targetETDate (YYYY-MM-DD).
 * Rules:
 *  - Historical backfill / ingestion timestamps NEVER create Today's News.
 *  - Duplicate reprints NEVER create Today's News.
 *  - Only newly announced events on targetETDate OR existing events with a verified
 *    substantive_change_date === targetETDate qualify.
 */
export function isTodayNews(event, targetETDate) {
  if (event.classification === 'duplicate_only') return false;
  if (event.window_bucket === 'pre_window_baseline' && event.dates?.substantive_change_date !== targetETDate) {
    return false;
  }
  const ann = event.dates?.announcement_date;
  const sub = event.dates?.substantive_change_date;
  const annPrec = event.dates?.announcement_date_precision || 'day';
  const subPrec = event.dates?.substantive_change_precision || 'day';
  if (annPrec === 'day' && ann === targetETDate) return true;
  if (subPrec === 'day' && sub === targetETDate && event.classification === 'substantive_update') return true;
  return false;
}

/**
 * Determine whether an event belongs in the 7-day rolling window ending on targetETDate.
 * Window is [targetETDate - 6 days, targetETDate] inclusive (e.g. Nov 25 .. Dec 1 = 7 days).
 */
export function isWithinSevenDays(event, targetETDate) {
  if (event.classification === 'duplicate_only') return false;
  const checkDates = [
    event.dates?.announcement_date_precision === 'day' ? event.dates?.announcement_date : null,
    event.dates?.substantive_change_precision === 'day' ? event.dates?.substantive_change_date : null,
  ].filter(Boolean);
  return checkDates.some((d) => {
    const delta = diffDays(targetETDate, d);
    return delta !== null && delta >= 0 && delta <= 6;
  });
}

export function loadDb(dbPath = DB_PATH) {
  const target = fs.existsSync(dbPath) ? dbPath : SNAPSHOT_PATH;
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

export function saveDb(db, dbPath = DB_PATH) {
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
}

export function restoreFrozenSnapshot(dbPath = DB_PATH) {
  const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  saveDb(snap, dbPath);
  return snap;
}

/**
 * Pure reconciliation engine: ingests candidate events & claims into db state.
 * - Preserves original announcement_date when applying substantive updates.
 * - Merges duplicate reprints under primary_event_id without inflating event counts.
 * - Prevents historical backfill from entering Today's News.
 * - Handles partial source failures without updating last_full_success_et.
 */
export function reconcileBatch(db, batch, options = {}) {
  const nowEt = options.nowEt || toETTimestamp(new Date());
  const targetDateEt = options.targetDateEt || nowEt.slice(0, 10);
  const runId = options.runId || `RUN-${Date.now()}`;
  const sourceResults = batch.sourceResults || [];
  const candidates = batch.events || [];
  const incomingClaims = batch.claims || [];

  let added = 0;
  let updated = 0;
  let duplicatesSkipped = 0;

  const eventMap = new Map(db.events.map((e) => [e.event_id, e]));
  const claimIds = new Set(db.claims.map((c) => c.claim_id));

  for (const cand of candidates) {
    const primaryId = cand.primary_event_id || cand.event_id;
    const existing = eventMap.get(primaryId) || eventMap.get(cand.event_id);

    if (cand.classification === 'duplicate_only') {
      if (existing) {
        existing.merged_duplicate_count = (existing.merged_duplicate_count || 0) + 1;
        existing.revision_history = existing.revision_history || [];
        existing.revision_history.push({
          revision_id: `REV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp_et: nowEt,
          change_type: 'duplicate_merged',
          summary: cand.duplicate_note || `归并重复报道：${cand.title}`,
          source_id: cand.source_id || 'INGEST-BATCH',
        });
      }
      duplicatesSkipped += 1;
      continue;
    }

    if (existing) {
      // Idempotent exact repeat check
      if (cand.content_hash && existing.content_hash === cand.content_hash) {
        duplicatesSkipped += 1;
        continue;
      }

      if (cand.is_substantive_change) {
        // Preserve original announcement_date; record new substantive_change_date
        existing.classification = 'substantive_update';
        existing.classification_label = '实质更新';
        existing.dates.substantive_change_date = cand.substantive_change_date || targetDateEt;
        existing.dates.substantive_change_precision = cand.substantive_change_precision || 'day';
        if (cand.delta_from_prior_state) {
          existing.delta_from_prior_state = cand.delta_from_prior_state;
        }
        existing.is_in_7d_window = isWithinSevenDays(existing, targetDateEt);
        existing.revision_history = existing.revision_history || [];
        existing.revision_history.push({
          revision_id: `REV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp_et: nowEt,
          change_type: 'substantive_update',
          summary: cand.revision_summary || `实质更新：${cand.delta_from_prior_state || cand.title}`,
          source_id: cand.source_id || 'INGEST-BATCH',
        });
        updated += 1;
      } else {
        // Non-substantive metadata/evidence append: does NOT alter substantive_change_date
        existing.revision_history = existing.revision_history || [];
        existing.revision_history.push({
          revision_id: `REV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp_et: nowEt,
          change_type: 'evidence_appended',
          summary: cand.revision_summary || '补充来源证据（不改变原事件日与实质状态）',
          source_id: cand.source_id || 'INGEST-BATCH',
        });
        updated += 1;
      }
    } else {
      const normalized = {
        ...cand,
        primary_event_id: primaryId,
        ingested_at_et: nowEt,
        is_effective_today: cand.dates?.effective_date === targetDateEt,
        is_in_7d_window: isWithinSevenDays(cand, targetDateEt),
        merged_duplicate_count: cand.merged_duplicate_count || 0,
        revision_history: cand.revision_history || [
          {
            revision_id: `REV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp_et: nowEt,
            change_type: 'created',
            summary: cand.revision_summary || `首次录入（事件日 ${cand.dates?.announcement_date || 'unknown'}）`,
            source_id: cand.source_id || 'INGEST-BATCH',
          },
        ],
      };
      db.events.unshift(normalized);
      eventMap.set(normalized.event_id, normalized);
      added += 1;
    }
  }

  for (const cl of incomingClaims) {
    if (!claimIds.has(cl.claim_id)) {
      db.claims.push(cl);
      claimIds.add(cl.claim_id);
    } else {
      duplicatesSkipped += 1;
    }
  }

  const hasFailures = sourceResults.some((s) => s.status !== 'ok');
  const allFailed = sourceResults.length > 0 && sourceResults.every((s) => s.status !== 'ok');
  const runStatus = allFailed ? 'failed' : hasFailures ? 'partial_failure' : 'success';
  const statusLabel =
    runStatus === 'success'
      ? '完整成功'
      : runStatus === 'partial_failure'
      ? '部分成功（保留未失败源更新）'
      : '运行失败';

  const todayNewCount = db.events.filter((e) => isTodayNews(e, targetDateEt)).length;

  const runRecord = {
    run_id: runId,
    started_at_et: options.startedAtEt || nowEt,
    completed_at_et: nowEt,
    status: runStatus,
    status_label: statusLabel,
    mode: options.mode || 'rolling_update',
    coverage_window: options.coverageWindow || `${db.meta.seven_day_window_start_et} — ${nowEt}`,
    sources_checked: sourceResults,
    events_added: added,
    events_updated: updated,
    duplicates_skipped: duplicatesSkipped,
    today_new_count: todayNewCount,
    is_frozen_snapshot: false,
  };

  db.pipeline_runs.unshift(runRecord);
  db.meta.last_run_et = nowEt;
  db.meta.last_run_status = runStatus;
  if (runStatus === 'success') {
    db.meta.last_full_success_et = nowEt;
  }

  return { db, runRecord };
}

/**
 * Fetch live updates from Federal Register API (rolling ET mode) for CMS & FDA.
 * Safe to call in production rolling mode; preserves snapshot if called in test mode.
 */
export async function runLiveRollingCheck(options = {}) {
  const db = loadDb(options.dbPath);
  const now = new Date();
  const nowEt = toETTimestamp(now);
  const todayEt = nowEt.slice(0, 10);
  const sevenDaysAgo = toETDate(new Date(now.getTime() - 6 * 86400000));

  const sourceResults = [];
  const candidateEvents = [];
  const candidateClaims = [];

  try {
    const frUrl =
      `https://www.federalregister.gov/api/v1/documents.json?` +
      `conditions%5Bagencies%5D%5B%5D=centers-for-medicare-medicaid-services&` +
      `conditions%5Bagencies%5D%5B%5D=food-and-drug-administration&` +
      `conditions%5Bpublication_date%5D%5Bgte%5D=${sevenDaysAgo}&` +
      `conditions%5Bpublication_date%5D%5Blte%5D=${todayEt}&per_page=20&order=newest`;
    const resp = await fetch(frUrl, { headers: { 'User-Agent': 'AccessPulseUS/1.0' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    sourceResults.push({ name: 'Federal Register API (CMS/FDA)', status: 'ok', http: resp.status, count: data.count || 0 });

    const knownFrUrls = new Set(db.claims.map((c) => c.direct_url));
    for (const doc of data.results || []) {
      if (!knownFrUrls.has(doc.html_url)) {
        // Check if pharma-access relevant before adding
        const text = `${doc.title} ${doc.abstract || ''}`.toLowerCase();
        const isExcludedNoise = /(medical devices;|food canning|reportable food|blood and blood components|animal drugs|color additive|infant formula)/.test(text);
        const isPharmaRelevant = /\b(drug|medicare|medicaid|part d|part b|prescription|biologic|nda|bla|formulary|voxelotor|oxbryta|negotiation|biosimilar|orphan drug)\b/.test(text);
        if (!isExcludedNoise && isPharmaRelevant) {
          const eid = `EVT-FR-${doc.document_number}`;
          candidateEvents.push({
            event_id: eid,
            primary_event_id: eid,
            title: doc.title,
            title_zh: `[实时滚动抓取] ${doc.title}`,
            summary_2min: doc.abstract || doc.title,
            classification: 'new_development',
            classification_label: '新进展',
            window_bucket: 'past_7d',
            is_in_90d_calendar: Boolean(doc.effective_on || doc.comments_close_on),
            dates: {
              announcement_date: doc.publication_date,
              announcement_date_precision: 'day',
              substantive_change_date: doc.publication_date,
              substantive_change_precision: 'day',
              effective_date: doc.effective_on || doc.comments_close_on || null,
              effective_date_precision: doc.effective_on || doc.comments_close_on ? 'day' : 'n/a',
              price_applicability_period: doc.dates || '见联邦公报原文',
              contract_year: 'CY 2027–2028',
              comment_deadline: doc.comments_close_on || null,
            },
            policy_status: doc.type === 'Proposed Rule' ? 'proposed' : 'finalized',
            policy_status_label: doc.type === 'Proposed Rule' ? '拟议/提案' : '已定案/公告',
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
            ranking_rationale: '实时滚动采集自 Federal Register 官方 API。',
            delta_from_prior_state: '来自实时滚动抓取的新刊登联邦公报条目。',
            analysis_chain: {
              raw_facts: `[事实] Federal Register Doc ${doc.document_number} (${doc.publication_date})：${doc.abstract || doc.title}`,
              prior_state: '[此前状态] 待结合前序规则背景核查。',
              key_delta: doc.title,
              affected_mechanisms_and_roles: 'Government Affairs & Market Access 团队需审阅公报正文确认具体产品与支付通道适用性。',
              commercial_implications: '[推断] 需打开原文确认实际商业影响范围。',
              next_verification_steps: `打开 ${doc.html_url} 核查具体条文。`,
            },
            uncertainties: {
              known_facts: `FR Doc ${doc.document_number} (${doc.publication_date})`,
              missing_evidence: '自动抓取摘要待人工审阅全文确认影响产品清单。',
              affected_decisions: '监管跟踪排期。',
              next_institution_and_doc: doc.html_url,
              source_conflict_note: null,
            },
          });
          candidateClaims.push({
            claim_id: `CLM-FR-${doc.document_number}`,
            event_id: eid,
            claim_text: doc.abstract || doc.title,
            epistemic_tag: 'fact',
            source_id: `SRC-FR-${doc.document_number}`,
            institution: 'Federal Register',
            document_title: doc.title,
            published_date: doc.publication_date,
            date_precision: 'day',
            locator: `Doc ${doc.document_number} (${doc.citation || 'FR'})`,
            direct_url: doc.html_url,
            access_status: 'verified_200',
            is_duplicate_reprint: false,
          });
        }
      }
    }
  } catch (err) {
    sourceResults.push({ name: 'Federal Register API (CMS/FDA)', status: 'failed', http: 0, note: err.message });
  }

  // Check CMS Newsroom & FDA Novel Approvals availability
  for (const [label, url] of [
    ['CMS Newsroom', 'https://www.cms.gov/about-cms/contact/newsroom'],
    ['FDA Novel Approvals 2026', 'https://www.fda.gov/drugs/novel-drug-approvals-fda/novel-drug-approvals-2026'],
  ]) {
    try {
      const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' } });
      sourceResults.push({ name: label, status: r.ok ? 'ok' : 'failed', http: r.status });
    } catch (err) {
      sourceResults.push({ name: label, status: 'failed', http: 0, note: err.message });
    }
  }

  const res = reconcileBatch(
    db,
    { sourceResults, events: candidateEvents, claims: candidateClaims },
    {
      mode: 'live_rolling_sync',
      nowEt,
      targetDateEt: todayEt,
      coverageWindow: `${sevenDaysAgo} 00:00 ET — ${nowEt}`,
    }
  );
  saveDb(res.db, options.dbPath);
  return res.runRecord;
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--restore-snapshot')) {
    restoreFrozenSnapshot();
    console.log('Restored frozen benchmark snapshot:', SNAPSHOT_PATH);
  } else if (args.includes('--mode=live')) {
    runLiveRollingCheck().then((run) => {
      console.log('Live rolling run completed:', JSON.stringify(run, null, 2));
    });
  } else {
    console.log('Usage: node pipeline/ingest.mjs [--mode=live | --restore-snapshot]');
  }
}
