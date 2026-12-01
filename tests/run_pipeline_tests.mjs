/**
 * Isolated Pipeline Acceptance Tests (Tests ①, ②, ⑥).
 * Operates exclusively on a temporary copy of the frozen snapshot so formal
 * research data under data/ is never polluted by synthetic test fixtures.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SNAPSHOT_PATH,
  isTodayNews,
  isWithinSevenDays,
  reconcileBatch,
  toETDate,
} from '../pipeline/ingest.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-qa-'));
const tmpDbPath = path.join(tmpDir, 'test_db.json');

function freshDb() {
  const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  fs.writeFileSync(tmpDbPath, JSON.stringify(snap, null, 2));
  return snap;
}

const results = [];
function record(id, name, input, expected, actual, passed) {
  results.push({ id, name, input, expected, actual, status: passed ? 'PASS' : 'FAIL' });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${id} ${name} -> ${actual}`);
}

try {
  // TEST ①: Historical backfill does NOT enter Today; substantive update on existing event DOES enter Today while preserving original announcement_date
  {
    const db = freshDb();
    const initialCount = db.events.length;
    const backfillEvent = {
      event_id: 'TEST-BACKFILL-001',
      primary_event_id: 'TEST-BACKFILL-001',
      title: 'Synthetic Historical Backfill Rule',
      title_zh: '历史补录测试条目',
      classification: 'new_development',
      dates: {
        announcement_date: '2026-11-10',
        announcement_date_precision: 'day',
        substantive_change_date: '2026-11-10',
        substantive_change_precision: 'day',
        effective_date: '2027-01-01',
        effective_date_precision: 'day',
      },
    };
    const subUpdate = {
      event_id: 'EVT-2026-005',
      primary_event_id: 'EVT-2026-005',
      title: 'CMS-4214-P2 Substantive Errata on Dec 1',
      is_substantive_change: true,
      substantive_change_date: '2026-12-01',
      substantive_change_precision: 'day',
      delta_from_prior_state: '测试实质更正：新增 Part B 谈判药 NDC-11 豁免条款',
      source_id: 'TEST-SRC-ERRATA',
    };
    const res = reconcileBatch(
      db,
      { sourceResults: [{ name: 'TestSource', status: 'ok', http: 200 }], events: [backfillEvent, subUpdate] },
      { nowEt: '2026-12-01T09:00:00-05:00', targetDateEt: '2026-12-01' }
    );
    const bf = res.db.events.find((e) => e.event_id === 'TEST-BACKFILL-001');
    const ev5 = res.db.events.find((e) => e.event_id === 'EVT-2026-005');

    const bfInToday = isTodayNews(bf, '2026-12-01');
    const ev5InToday = isTodayNews(ev5, '2026-12-01');
    const origDatePreserved = ev5.dates.announcement_date === '2026-11-25';

    assert.equal(bfInToday, false);
    assert.equal(ev5InToday, true);
    assert.equal(origDatePreserved, true);
    assert.equal(res.db.events.length, initialCount + 1);
    record(
      'TEST-1',
      '历史补录隔离与已有事件实质更新进今日',
      'Backfill(ann=2026-11-10, ingested=2026-12-01) + SubstantiveUpdate(EVT-2026-005, sub=2026-12-01)',
      'Backfill today=false; EVT-2026-005 today=true & announcement_date=2026-11-25 preserved',
      `bfInToday=${bfInToday}, ev5InToday=${ev5InToday}, origAnn=${ev5.dates.announcement_date}`,
      true
    );
  }

  // TEST ②: America/New_York date boundary, 7-day boundary, and 3 duplicate reprints merged into 1 primary event
  {
    const db = freshDb();
    const etLateNight = toETDate('2026-12-01T04:30:00Z'); // 23:30 ET Nov 30
    const etMorning = toETDate('2026-12-01T05:30:00Z');   // 00:30 ET Dec 1
    assert.equal(etLateNight, '2026-11-30');
    assert.equal(etMorning, '2026-12-01');

    const dayInside = { dates: { announcement_date: '2026-11-25', announcement_date_precision: 'day' }, classification: 'new_development' };
    const dayOutside = { dates: { announcement_date: '2026-11-24', announcement_date_precision: 'day' }, classification: 'new_development' };
    assert.equal(isWithinSevenDays(dayInside, '2026-12-01'), true);
    assert.equal(isWithinSevenDays(dayOutside, '2026-12-01'), false);

    const beforeLen = db.events.length;
    const beforeDups = db.events.find((e) => e.event_id === 'EVT-2026-001').merged_duplicate_count;
    const reprints = [1, 2, 3].map((n) => ({
      event_id: `DUP-OXB-${n}`,
      primary_event_id: 'EVT-2026-001',
      title: `Reprint #${n} of Oxbryta NDA Withdrawal`,
      classification: 'duplicate_only',
      source_id: `REPRINT-${n}`,
    }));
    const res = reconcileBatch(
      db,
      { sourceResults: [{ name: 'MediaFeed', status: 'ok', http: 200 }], events: reprints },
      { nowEt: '2026-12-01T06:55:00-05:00', targetDateEt: '2026-12-01' }
    );
    const afterDups = res.db.events.find((e) => e.event_id === 'EVT-2026-001').merged_duplicate_count;
    assert.equal(res.db.events.length, beforeLen);
    assert.equal(afterDups, beforeDups + 3);
    assert.equal(res.runRecord.duplicates_skipped, 3);
    record(
      'TEST-2',
      '美东日期、7天边界与3篇重复报道归并',
      'UTC 04:30 vs 05:30; Nov 24 vs Nov 25; 3x duplicate_only -> EVT-2026-001',
      '04:30Z=11-30, 05:30Z=12-01; Nov25=true/Nov24=false; event count unchanged & +3 merged',
      `et=${etLateNight}/${etMorning}, 7d=${isWithinSevenDays(dayInside, '2026-12-01')}/${isWithinSevenDays(dayOutside, '2026-12-01')}, count=${res.db.events.length}, merged=${beforeDups}->${afterDups}`,
      true
    );
  }

  // TEST ⑥: Duplicate import idempotency, partial failure preserving last_full_success_et, and retry success
  {
    const db = freshDb();
    const initialFullSuccess = db.meta.last_full_success_et;
    const initialEventCount = db.events.length;

    // 1) Duplicate import of existing claim & same-hash event
    const r1 = reconcileBatch(
      db,
      {
        sourceResults: [{ name: 'CMS', status: 'ok', http: 200 }],
        events: [{ event_id: 'DUP-1', primary_event_id: 'EVT-2026-006', classification: 'duplicate_only', title: 'Repeat' }],
        claims: [db.claims[0]],
      },
      { nowEt: '2026-12-01T07:05:00-05:00', targetDateEt: '2026-12-01' }
    );
    assert.equal(r1.db.events.length, initialEventCount);
    assert.equal(r1.runRecord.duplicates_skipped, 2);
    const afterDupFullSuccess = r1.db.meta.last_full_success_et;

    // 2) Partial failure run (one source 503, one 200) -> last_full_success_et must NOT advance past 07:05
    const r2 = reconcileBatch(
      r1.db,
      {
        sourceResults: [
          { name: 'Federal Register', status: 'ok', http: 200 },
          { name: 'Medicaid.gov', status: 'failed', http: 503, note: 'Upstream timeout' },
        ],
        events: [],
      },
      { nowEt: '2026-12-01T07:10:00-05:00', targetDateEt: '2026-12-01' }
    );
    assert.equal(r2.runRecord.status, 'partial_failure');
    assert.equal(r2.db.meta.last_full_success_et, afterDupFullSuccess);
    const partialFullSuccess = r2.db.meta.last_full_success_et;

    // 3) Retry full success -> last_full_success_et advances
    const r3 = reconcileBatch(
      r2.db,
      {
        sourceResults: [
          { name: 'Federal Register', status: 'ok', http: 200 },
          { name: 'Medicaid.gov', status: 'ok', http: 200 },
        ],
        events: [],
      },
      { nowEt: '2026-12-01T07:15:00-05:00', targetDateEt: '2026-12-01' }
    );
    assert.equal(r3.runRecord.status, 'success');
    assert.equal(r3.db.meta.last_full_success_et, '2026-12-01T07:15:00-05:00');
    assert.equal(r3.db.events.length, initialEventCount);
    assert.equal(r3.db.pipeline_runs.length, 5);

    record(
      'TEST-6',
      '重复导入、部分失败与重试恢复测试',
      'Dup import -> Partial failure (503) -> Retry full success (200)',
      `Count stays ${initialEventCount}; partial failure keeps last_full_success=${afterDupFullSuccess}; retry advances to 07:15 ET`,
      `count=${r3.db.events.length}, partial_full_success=${partialFullSuccess}, retry_full_success=${r3.db.meta.last_full_success_et}, runs=${r3.db.pipeline_runs.length}`,
      true
    );
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

fs.mkdirSync(path.join(process.cwd(), 'qa'), { recursive: true });
fs.writeFileSync(path.join(process.cwd(), 'qa', 'pipeline_test_results.json'), JSON.stringify(results, null, 2));
console.log('Saved qa/pipeline_test_results.json');
