/**
 * R02 Isolated Update, Hash-Skip & Partial-Failure Tests (Tests 2 & 3).
 * Runs exclusively in a temporary sandbox directory so production/snapshot files are untouched.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDailyUpdate, restoreR02Snapshot } from '../pipeline/daily_update.mjs';
import { DATA_DIR } from '../pipeline/ingest.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-r02-qa-'));
const tmpDbPath = path.join(tmpDir, 'workbench_db.json');
const tmpHashPath = path.join(tmpDir, 'source_hashes.json');
const r02SnapPath = path.join(DATA_DIR, 'snapshots', 'snapshot_2026-12-01_1130ET.json');

const out = [];
function logRes(id, name, input, expected, actual, passed) {
  out.push({ id, name, input, expected, actual, status: passed ? 'PASS' : 'FAIL' });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${id} ${name} -> ${actual}`);
}

try {
  // 1) Seed from frozen R02 snapshot and run real incremental update twice (first real check, second no-change hash skip)
  fs.copyFileSync(r02SnapPath, tmpDbPath);
  const r1 = await runDailyUpdate({
    dbPath: tmpDbPath,
    hashPath: tmpHashPath,
    syncPublic: false,
    mode: 'qa_real_update_1',
  });
  const r2 = await runDailyUpdate({
    dbPath: tmpDbPath,
    hashPath: tmpHashPath,
    syncPublic: false,
    mode: 'qa_real_update_2_no_change',
  });
  const dbAfter2 = JSON.parse(fs.readFileSync(tmpDbPath, 'utf8'));
  assert.equal(r1.events_added, 0);
  assert.equal(r2.events_added, 0);
  assert.equal(r2.llm_telemetry.calls, 0);
  assert.equal(r2.llm_telemetry.input_tokens, 0);
  assert.equal(r2.llm_telemetry.output_tokens, 0);
  assert.ok(r2.llm_telemetry.skipped_steps.some((s) => s.includes('hash unchanged')));

  // Verify restoreR02Snapshot restores exact 21 events
  const restored = restoreR02Snapshot(tmpDbPath);
  assert.equal(restored.events.length, 21);
  assert.equal(restored.meta.cutoff_et, '2026-12-01T11:30:00-05:00');

  logRes(
    'R02-TEST-2',
    '真实更新、重复投递幂等与 R02 快照还原（含无变化跳过模型）',
    'Run daily_update twice from R02 snapshot + restoreR02Snapshot',
    'added=0/0, calls=0, input_tokens=0, skipped_steps logs unchanged hashes, restore=21 events',
    `r1_added=${r1.events_added}, r2_calls=${r2.llm_telemetry.calls}, skipped=${r2.llm_telemetry.skipped_steps.length}, restored_events=${restored.events.length}, runs_recorded=${dbAfter2.pipeline_runs.length}`,
    true
  );

  // 2) Isolated partial failure test (simulate Federal Register 503 outage)
  const beforeFailFullSuccess = restored.meta.last_full_success_et;
  const rFail = await runDailyUpdate({
    dbPath: tmpDbPath,
    hashPath: tmpHashPath,
    syncPublic: false,
    mode: 'qa_simulated_partial_failure',
    simulateFailSource: 'Federal Register API (CMS/FDA)',
    nowEt: '2026-12-01T11:58:00-05:00',
  });
  const dbFail = JSON.parse(fs.readFileSync(tmpDbPath, 'utf8'));
  assert.equal(rFail.status, 'partial_failure');
  assert.equal(dbFail.meta.last_full_success_et, beforeFailFullSuccess);
  assert.ok(dbFail.meta.gap_summary.includes('Federal Register API'));
  assert.equal(dbFail.events.length, 21);

  logRes(
    'R02-TEST-3',
    '隔离环境模拟单源不可用（部分失败降级与缺口展示）',
    'simulateFailSource="Federal Register API (CMS/FDA)"',
    'status=partial_failure, gap_summary names failed source, 21 events preserved, last_full_success_et unchanged',
    `status=${rFail.status}, last_full_success=${dbFail.meta.last_full_success_et}, events=${dbFail.events.length}, gap="${dbFail.meta.gap_summary}"`,
    true
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

fs.mkdirSync(path.join(process.cwd(), 'qa'), { recursive: true });
fs.writeFileSync(path.join(process.cwd(), 'qa', 'r02_isolation_results.json'), JSON.stringify(out, null, 2));
console.log('Saved qa/r02_isolation_results.json');
