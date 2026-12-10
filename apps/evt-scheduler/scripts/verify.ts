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

function makeSettings(year: number, month: number): ScheduleSettings {
  return {
    year,
    month,
    weights: { weekday: 1, saturday: 1.5, holiday: 2 },
    globalPreference: 'consecutive',
    globalMaxConsecutive: 5,
    compact5WeekLayout: true,
    treatLongWeekendSatAsHoliday: true,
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
  console.log('ALL TS TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
