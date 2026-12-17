import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultDoctors } from '../src/data/defaultDoctors';
import { generateDefaultMonthDays } from '../src/data/taiwanHolidays';
import { exportScheduleToExcel, getExportFilename } from '../src/excel/exporter';
import { importFromExistingExcel } from '../src/excel/importer';
import { computeScheduleStats, getTamsuiDoctor, solveSchedule } from '../src/solver/scheduler';
import { parseQuickRuleText } from '../src/utils/dateParser';
import type { ScheduleSettings } from '../src/types';

const OUT_DIR = '/tmp/evt-verify';
fs.mkdirSync(OUT_DIR, { recursive: true });

function makeSettings(year: number, month: number, balanceHolidays = true): ScheduleSettings {
  return {
    year,
    month,
    weights: { weekday: 1, saturday: 1.5, holiday: 2 },
    globalPreference: 'consecutive',
    globalMaxConsecutive: 5,
    compact5WeekLayout: true,
    treatLongWeekendSatAsHoliday: true,
    balanceHolidays,
  };
}

async function runTests() {
  console.log('--- Test 1: Parser & Real 2026/10 Benchmark ---');
  const docs = createDefaultDoctors();
  const notes202610: Record<string, string> = {
    黃俊肇: '9/25-10/05, 10/9-10/15, 10/21-25',
    周兆亮: '10/19-10/25',
    黃勇評: '排10/1~10/8 (ex:W3)',
    姜信帆: '10/6-9 ,  21-25',
    謝棖智: '10/9.10.11.24.25.26',
    魏士揚: '10/26-31',
  };

  for (const d of docs) {
    const parsed = parseQuickRuleText(notes202610[d.name], 2026, 10);
    if (parsed.hasAllowedRule) d.allowedDays = parsed.allowedDays;
    if (parsed.hasUnavailableRule) d.unavailableDays = parsed.unavailableDays;
    if (parsed.hasFixedWeekdayRule) d.fixedOffWeekdays = parsed.fixedOffWeekdays;
  }

  assert.deepEqual(docs[0].unavailableDays, [1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25]);
  assert.deepEqual(docs[2].allowedDays, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(docs[2].fixedOffWeekdays, [3]);
  assert.deepEqual(docs[4].unavailableDays, [9, 10, 11, 24, 25, 26]);
  assert.deepEqual(docs[5].unavailableDays, [26, 27, 28, 29, 30, 31]);

  // Also test "排前半，No8/14-16"
  const p8 = parseQuickRuleText('排前半，No8/14-16', 2026, 8);
  assert.deepEqual(p8.allowedDays, Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(p8.unavailableDays, [14, 15, 16]);

  // Regression tests for "不排" not triggering "排" (allowed)
  const pNotPai1 = parseQuickRuleText('不排 10/6-9', 2026, 10);
  assert.equal(pNotPai1.hasAllowedRule, false);
  assert.equal(pNotPai1.hasUnavailableRule, true);
  assert.deepEqual(pNotPai1.allowedDays, []);
  assert.deepEqual(pNotPai1.unavailableDays, [6, 7, 8, 9]);

  const pNotPai2 = parseQuickRuleText('不排10/6-9, 21-25', 2026, 10);
  assert.equal(pNotPai2.hasAllowedRule, false);
  assert.deepEqual(pNotPai2.unavailableDays, [6, 7, 8, 9, 21, 22, 23, 24, 25]);

  const pMix1 = parseQuickRuleText('排前半，不排8/14-16', 2026, 8);
  assert.deepEqual(pMix1.allowedDays, Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(pMix1.unavailableDays, [14, 15, 16]);

  const pMix2 = parseQuickRuleText('不排8/14-16，排前半', 2026, 8);
  assert.deepEqual(pMix2.allowedDays, Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(pMix2.unavailableDays, [14, 15, 16]);

  const settings10 = makeSettings(2026, 10);
  const days10 = generateDefaultMonthDays(2026, 10, true);

  const prevSolutions: Record<number, string>[] = [];
  const sigs = new Set<string>();
  let sol10!: Record<number, string>;

  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    const res = solveSchedule(docs, days10, settings10, {}, prevSolutions, 1000 + k * 7919);
    const dt = (performance.now() - t0).toFixed(1);
    if (!res.solution) throw new Error(`Expected solution #${k + 1}`);
    const sol = res.solution;
    assert.equal(res.diagnostics.length, 0);
    const ev = computeScheduleStats(docs, days10, settings10, sol.assignments);
    assert.equal(ev.hardViolations, 0, 'Zero hard violations expected');
    assert.ok(ev.spread <= 1.0, `Expected spread <= 1.0, got ${ev.spread}`);
    const sig = days10.map((d) => sol.assignments[d.day]).join(',');
    assert.ok(!sigs.has(sig), `Solution #${k + 1} should be distinct`);
    sigs.add(sig);
    prevSolutions.push(sol.assignments);
    if (k === 0) sol10 = sol.assignments;
    console.log(`  Solution #${k + 1}: spread=${ev.spread}, time=${dt}ms`);
  }

  console.log('--- Test 2: Mixed Preferences & Locked Days ---');
  const mixedDocs = createDefaultDoctors();
  mixedDocs[0].shiftPreference = 'distributed';
  mixedDocs[3].shiftPreference = 'distributed';
  const locks: Record<number, string> = { 1: mixedDocs[0].id, 10: mixedDocs[1].id, 20: mixedDocs[2].id };
  const resMix = solveSchedule(mixedDocs, days10, settings10, locks, [], 42);
  if (!resMix.solution) throw new Error('Expected mixed solution');
  assert.equal(resMix.solution.assignments[1], mixedDocs[0].id);
  assert.equal(resMix.solution.assignments[10], mixedDocs[1].id);
  assert.equal(resMix.solution.assignments[20], mixedDocs[2].id);
  const evMix = computeScheduleStats(mixedDocs, days10, settings10, resMix.solution.assignments);
  assert.equal(evMix.hardViolations, 0);
  const distStat0 = evMix.stats.find((s) => s.doctorId === mixedDocs[0].id)!;
  const distStat3 = evMix.stats.find((s) => s.doctorId === mixedDocs[3].id)!;
  console.log(`  Mixed spread=${evMix.spread}, doc0 adj=${distStat0.adjacentPairs}, doc3 adj=${distStat3.adjacentPairs}`);
  assert.equal(distStat0.adjacentPairs, 0, 'Distributed doc 0 should avoid adjacent days');
  assert.equal(distStat3.adjacentPairs, 0, 'Distributed doc 3 should avoid adjacent days');

  console.log('--- Test 3: Infeasibility Detection ---');
  const badDocs = createDefaultDoctors();
  for (const d of badDocs) d.unavailableDays = [15];
  const badRes = solveSchedule(badDocs, days10, settings10);
  assert.equal(badRes.solution, null);
  assert.ok(badRes.diagnostics.some((i) => i.day === 15), 'Should report Oct 15 conflict');

  console.log('--- Test 4: Export 4 Edge-Case Months to Excel ---');
  // 2026-10 (uses real sol10)
  const buf10 = await exportScheduleToExcel(docs, days10, settings10, sol10);
  fs.writeFileSync(path.join(OUT_DIR, getExportFilename(2026, 10)), buf10);

  // 2026-03 (6-week Sunday-start -> wraps 30, 31 to row 3)
  const docsDefault = createDefaultDoctors();
  const s03 = makeSettings(2026, 3);
  const d03 = generateDefaultMonthDays(2026, 3, true);
  const r03 = solveSchedule(docsDefault, d03, s03, {}, [], 101);
  if (!r03.solution) throw new Error('Expected r03');
  fs.writeFileSync(
    path.join(OUT_DIR, getExportFilename(2026, 3)),
    await exportScheduleToExcel(docsDefault, d03, s03, r03.solution.assignments)
  );

  // 2026-06 (Monday-start -> 台北/淡水 placed in G20/G22)
  const s06 = makeSettings(2026, 6);
  const d06 = generateDefaultMonthDays(2026, 6, true);
  const r06 = solveSchedule(docsDefault, d06, s06, {}, [], 202);
  if (!r06.solution) throw new Error('Expected r06');
  fs.writeFileSync(
    path.join(OUT_DIR, getExportFilename(2026, 6)),
    await exportScheduleToExcel(docsDefault, d06, s06, r06.solution.assignments)
  );

  // 2026-02 (Lunar New Year labels 16(除夕)..19(初三))
  const s02 = makeSettings(2026, 2);
  const d02 = generateDefaultMonthDays(2026, 2, true);
  const r02 = solveSchedule(docsDefault, d02, s02, {}, [], 303);
  if (!r02.solution) throw new Error('Expected r02');
  fs.writeFileSync(
    path.join(OUT_DIR, getExportFilename(2026, 2)),
    await exportScheduleToExcel(docsDefault, d02, s02, r02.solution.assignments)
  );

  console.log('--- Test 5: Import Real EVT班202610.xlsx ---');
  const realFile = '/Users/chiang/Library/CloudStorage/OneDrive-個人/01_常用/intervention班/EVT班202610.xlsx';
  const realBytes = fs.readFileSync(realFile);
  const imported = await importFromExistingExcel(realBytes, 2026, 10);
  assert.equal(imported.year, 2026);
  assert.equal(imported.month, 10);
  assert.equal(imported.doctors.length, 6);
  assert.deepEqual(
    imported.doctors.map((d) => d.name),
    ['黃俊肇', '周兆亮', '黃勇評', '姜信帆', '謝棖智', '魏士揚']
  );
  assert.deepEqual(imported.doctors[1].fixedOffWeekdays, [3]);
  assert.deepEqual(imported.doctors[2].fixedOffWeekdays, [3]);
  assert.equal(getTamsuiDoctor(imported.doctors, imported.doctors[0].id)?.name, '周兆亮');
  console.log('  Imported doctors & colors:', imported.doctors.map((d) => `${d.name}:${d.color}`).join(', '));

  console.log('--- Test 6: Holiday Balance & Whole-Weekend Preservation ---');
  // 2026-08: 5 clean Sat+Sun weekends (10 off-days), 6 default doctors -> each gets at most 1 weekend (<= 2 off-days), 0 splits
  const s08Bal = makeSettings(2026, 8, true);
  const d08 = generateDefaultMonthDays(2026, 8, true);
  const r08Bal = solveSchedule(docsDefault, d08, s08Bal, {}, [], 777);
  if (!r08Bal.solution) throw new Error('Expected r08Bal');
  const ev08Bal = computeScheduleStats(docsDefault, d08, s08Bal, r08Bal.solution.assignments);
  assert.equal(ev08Bal.hardViolations, 0);
  assert.ok(ev08Bal.spread <= 0.5, `Expected 2026-08 spread <= 0.5, got ${ev08Bal.spread}`);
  assert.equal(ev08Bal.weekendSplits, 0, `Expected 2026-08 weekendSplits === 0, got ${ev08Bal.weekendSplits}`);
  const maxOff08 = Math.max(...ev08Bal.stats.map((s) => s.saturdayCount + s.holidayCount));
  assert.ok(maxOff08 <= 2, `Expected 2026-08 max off-days <= 2, got ${maxOff08}`);
  assert.ok(
    Math.abs(r08Bal.solution.score - ev08Bal.cost) < 1e-6,
    `Solver cost (${r08Bal.solution.score}) must match computeScheduleStats (${ev08Bal.cost})`
  );

  // 2026-07: 4 clean Sat+Sun weekends (8 off-days), 6 default doctors -> 4 doctors get 1 whole weekend (2 days), 2 get 0
  const s07Bal = makeSettings(2026, 7, true);
  const d07 = generateDefaultMonthDays(2026, 7, true);
  const r07Bal = solveSchedule(docsDefault, d07, s07Bal, {}, [], 888);
  if (!r07Bal.solution) throw new Error('Expected r07Bal');
  const ev07Bal = computeScheduleStats(docsDefault, d07, s07Bal, r07Bal.solution.assignments);
  assert.equal(ev07Bal.hardViolations, 0);
  assert.ok(ev07Bal.spread <= 0.5, `Expected 2026-07 spread <= 0.5, got ${ev07Bal.spread}`);
  assert.ok(ev07Bal.weekendSplits <= 2, `Expected 2026-07 weekendSplits <= 2, got ${ev07Bal.weekendSplits}`);
  const maxOff07 = Math.max(...ev07Bal.stats.map((s) => s.saturdayCount + s.holidayCount));
  assert.ok(maxOff07 <= 2, `Expected 2026-07 max off-days <= 2, got ${maxOff07}`);

  // Toggling balanceHolidays=false still produces valid zero-violation schedule
  const s08Off = makeSettings(2026, 8, false);
  const r08Off = solveSchedule(docsDefault, d08, s08Off, {}, [], 777);
  if (!r08Off.solution) throw new Error('Expected r08Off');
  const ev08Off = computeScheduleStats(docsDefault, d08, s08Off, r08Off.solution.assignments);
  assert.equal(ev08Off.hardViolations, 0);
  assert.ok(Math.abs(r08Off.solution.score - ev08Off.cost) < 1e-6);
  console.log(
    `  2026-08 spread=${ev08Bal.spread}, maxOff=${maxOff08}, splits=${ev08Bal.weekendSplits} | 2026-07 spread=${ev07Bal.spread}, maxOff=${maxOff07}, splits=${ev07Bal.weekendSplits}`
  );

  console.log('ALL TS TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
