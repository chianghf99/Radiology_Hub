import { getIsoWeekday } from '../data/taiwanHolidays';
import type {
  DayConfig,
  DayEligibility,
  DoctorConfig,
  DoctorStats,
  FeasibilityIssue,
  ScheduleSettings,
  SolveResult,
} from '../types';

const WEEKDAY_SHORT = ['', '週一', '週二', '週三', '週四', '週五', '週六', '週日'];

/**
 * Computes Tamsui (淡水) doctor ID cyclically from Taipei (台北) doctor ID.
 */
export function getTamsuiDoctor(doctors: DoctorConfig[], taipeiDoctorId: string): DoctorConfig | undefined {
  if (doctors.length === 0) return undefined;
  const idx = doctors.findIndex((d) => d.id === taipeiDoctorId);
  if (idx < 0) return undefined;
  return doctors[(idx + 1) % doctors.length];
}

export function validateAssignment(
  doc: DoctorConfig,
  year: number,
  month: number,
  day: number
): DayEligibility {
  const reasons: string[] = [];
  const softReasons: string[] = [];
  const wd = getIsoWeekday(year, month, day);

  if (doc.unavailableDays.includes(day)) {
    reasons.push('休假/不值班日');
  }
  if (doc.allowedDays.length > 0 && !doc.allowedDays.includes(day)) {
    reasons.push('非限定可排範圍');
  }
  if (doc.fixedOffWeekdays.includes(wd)) {
    if (doc.fixedOffMode === 'hard') {
      reasons.push(`固定${WEEKDAY_SHORT[wd]}不排`);
    } else {
      softReasons.push(`固定${WEEKDAY_SHORT[wd]}較不方便(軟)`);
    }
  }

  return {
    doctorId: doc.id,
    eligibleHard: reasons.length === 0,
    reasons,
    softReasons,
  };
}

export function getDayEligibilityMap(
  doctors: DoctorConfig[],
  year: number,
  month: number,
  day: number
): Record<string, DayEligibility> {
  const map: Record<string, DayEligibility> = {};
  for (const doc of doctors) {
    map[doc.id] = validateAssignment(doc, year, month, day);
  }
  return map;
}

export function checkFeasibility(
  doctors: DoctorConfig[],
  days: DayConfig[],
  settings: ScheduleSettings,
  lockedAssignments: Record<number, string>
): FeasibilityIssue[] {
  const issues: FeasibilityIssue[] = [];
  if (doctors.length === 0) {
    issues.push({ message: '尚未設定任何排班醫師' });
    return issues;
  }

  const docIds = new Set(doctors.map((d) => d.id));

  for (const dayCfg of days) {
    const lockedDocId = lockedAssignments[dayCfg.day];
    if (lockedDocId && docIds.has(lockedDocId)) {
      continue;
    }
    const eligibleCount = doctors.filter(
      (doc) => validateAssignment(doc, settings.year, settings.month, dayCfg.day).eligibleHard
    ).length;

    if (eligibleCount === 0) {
      issues.push({
        day: dayCfg.day,
        message: `${settings.month}/${dayCfg.day} 沒有任何符合條件的醫師可排班（所有醫師皆休假、固定不方便或不在限定範圍內）`,
      });
    }
  }

  // Check if any doctor has allowedDays set, yet 0 eligible days within that allowed range
  for (const doc of doctors) {
    if (doc.allowedDays.length > 0) {
      const validAllowed = doc.allowedDays.filter((d) => {
        if (d < 1 || d > days.length) return false;
        return validateAssignment(doc, settings.year, settings.month, d).eligibleHard;
      });
      if (validAllowed.length === 0) {
        issues.push({
          doctorId: doc.id,
          message: `${doc.name} 設定了限定排班範圍，但扣除休假與固定不方便星期後，已無任何可排日期`,
        });
      }
    }
  }

  return issues;
}

export function computeScheduleStats(
  doctors: DoctorConfig[],
  days: DayConfig[],
  settings: ScheduleSettings,
  assignments: Record<number, string>
): {
  stats: DoctorStats[];
  spread: number;
  variance: number;
  holidaySpread: number;
  holidayDaySpread: number;
  weekendSplits: number;
  softViolations: number;
  hardViolations: number;
  cost: number;
} {
  const n = doctors.length;
  const docIndex = new Map<string, number>();
  doctors.forEach((d, idx) => docIndex.set(d.id, idx));

  const weekdayCount = new Array<number>(n).fill(0);
  const saturdayCount = new Array<number>(n).fill(0);
  const holidayCount = new Array<number>(n).fill(0);
  const totalDays = new Array<number>(n).fill(0);
  const weightedPoints = new Array<number>(n).fill(0);
  const holWeighted = new Array<number>(n).fill(0);
  const softOffViolations = new Array<number>(n).fill(0);
  const hardViolations = new Array<number>(n).fill(0);
  const dayAssignedIdx = new Array<number>(days.length).fill(-1);

  for (let i = 0; i < days.length; i++) {
    const dayCfg = days[i];
    const docId = assignments[dayCfg.day];
    const idx = docId !== undefined ? (docIndex.get(docId) ?? -1) : -1;
    dayAssignedIdx[i] = idx;
    if (idx < 0) continue;

    totalDays[idx]++;
    if (dayCfg.type === 'weekday') {
      weekdayCount[idx]++;
      weightedPoints[idx] += settings.weights.weekday;
    } else if (dayCfg.type === 'saturday') {
      saturdayCount[idx]++;
      weightedPoints[idx] += settings.weights.saturday;
      holWeighted[idx] += settings.weights.saturday;
    } else {
      holidayCount[idx]++;
      weightedPoints[idx] += settings.weights.holiday;
      holWeighted[idx] += settings.weights.holiday;
    }

    const elig = validateAssignment(doctors[idx], settings.year, settings.month, dayCfg.day);
    if (!elig.eligibleHard) hardViolations[idx]++;
    if (elig.softReasons.length > 0) softOffViolations[idx]++;
  }

  const docPref = doctors.map((d) =>
    d.shiftPreference === 'inherit' ? settings.globalPreference : d.shiftPreference
  );

  let weekendSplits = 0;
  let penalizedWeekendSplits = 0;
  for (let i = 1; i < days.length; i++) {
    const prevIdx = dayAssignedIdx[i - 1];
    const curIdx = dayAssignedIdx[i];
    if (
      days[i - 1].type !== 'weekday' &&
      days[i].type !== 'weekday' &&
      prevIdx >= 0 &&
      curIdx >= 0 &&
      prevIdx !== curIdx
    ) {
      weekendSplits++;
      if (docPref[prevIdx] !== 'distributed' && docPref[curIdx] !== 'distributed') {
        penalizedWeekendSplits++;
      }
    }
  }

  const blocks = new Array<number>(n).fill(0);
  const maxRunLength = new Array<number>(n).fill(0);
  const isolatedDays = new Array<number>(n).fill(0);
  const adjacentPairs = new Array<number>(n).fill(0);
  const twoDayGapPairs = new Array<number>(n).fill(0);

  let currentRunIdx = -1;
  let currentRunLen = 0;

  for (let i = 0; i < days.length; i++) {
    const idx = dayAssignedIdx[i];
    if (idx === currentRunIdx && idx >= 0) {
      currentRunLen++;
    } else {
      if (currentRunIdx >= 0) {
        if (currentRunLen > maxRunLength[currentRunIdx]) {
          maxRunLength[currentRunIdx] = currentRunLen;
        }
        if (currentRunLen === 1) {
          isolatedDays[currentRunIdx]++;
        }
      }
      currentRunIdx = idx;
      currentRunLen = idx >= 0 ? 1 : 0;
      if (idx >= 0) {
        blocks[idx]++;
      }
    }

    if (idx >= 0) {
      if (i > 0 && dayAssignedIdx[i - 1] === idx) {
        adjacentPairs[idx]++;
      }
      if (i > 1 && dayAssignedIdx[i - 2] === idx) {
        twoDayGapPairs[idx]++;
      }
    }
  }
  if (currentRunIdx >= 0) {
    if (currentRunLen > maxRunLength[currentRunIdx]) {
      maxRunLength[currentRunIdx] = currentRunLen;
    }
    if (currentRunLen === 1) {
      isolatedDays[currentRunIdx]++;
    }
  }

  let minW = Infinity;
  let maxW = -Infinity;
  let sumW = 0;
  let minD = Infinity;
  let maxD = -Infinity;
  let minHolW = Infinity;
  let maxHolW = -Infinity;
  let sumHolW = 0;
  let minHolD = Infinity;
  let maxHolD = -Infinity;
  let totalSoft = 0;
  let totalHard = 0;

  for (let p = 0; p < n; p++) {
    if (weightedPoints[p] < minW) minW = weightedPoints[p];
    if (weightedPoints[p] > maxW) maxW = weightedPoints[p];
    sumW += weightedPoints[p];
    if (totalDays[p] < minD) minD = totalDays[p];
    if (totalDays[p] > maxD) maxD = totalDays[p];
    if (holWeighted[p] < minHolW) minHolW = holWeighted[p];
    if (holWeighted[p] > maxHolW) maxHolW = holWeighted[p];
    sumHolW += holWeighted[p];
    const holD = saturdayCount[p] + holidayCount[p];
    if (holD < minHolD) minHolD = holD;
    if (holD > maxHolD) maxHolD = holD;
    totalSoft += softOffViolations[p];
    totalHard += hardViolations[p];
  }

  const spread = n > 0 ? Math.round((maxW - minW) * 1000) / 1000 : 0;
  const holidaySpread = n > 0 ? Math.round((maxHolW - minHolW) * 1000) / 1000 : 0;
  const holidayDaySpread = n > 0 ? maxHolD - minHolD : 0;
  const meanW = n > 0 ? sumW / n : 0;
  const meanHolW = n > 0 ? sumHolW / n : 0;
  let variance = 0;
  let holVariance = 0;
  for (let p = 0; p < n; p++) {
    const diff = weightedPoints[p] - meanW;
    variance += diff * diff;
    const hDiff = holWeighted[p] - meanHolW;
    holVariance += hDiff * hDiff;
  }

  // Compute excess consecutive runs and preference cost
  let excessRunCost = 0;
  let prefCost = 0;

  // Walk runs again for accurate excess over maxConsecutive
  let runIdx = -1;
  let runLen = 0;
  const flushRun = (p: number, len: number) => {
    if (p < 0 || len <= 0) return;
    const cap = doctors[p].maxConsecutive ?? settings.globalMaxConsecutive;
    if (cap > 0 && len > cap) {
      excessRunCost += 4000 * (len - cap) * (len - cap);
    }
  };
  for (let i = 0; i < days.length; i++) {
    const idx = dayAssignedIdx[i];
    if (idx === runIdx) {
      runLen++;
    } else {
      flushRun(runIdx, runLen);
      runIdx = idx;
      runLen = 1;
    }
  }
  flushRun(runIdx, runLen);

  for (let p = 0; p < n; p++) {
    const pref = docPref[p];

    if (pref === 'consecutive') {
      prefCost += 75 * Math.max(0, blocks[p] - 1) + 25 * isolatedDays[p];
    } else if (pref === 'distributed') {
      prefCost += 140 * adjacentPairs[p] + 35 * twoDayGapPairs[p];
    }
  }

  const daySpread = n > 0 ? maxD - minD : 0;
  const holidayCost = settings.balanceHolidays
    ? 65 * holVariance +
      (settings.globalPreference !== 'distributed' ? 620 * penalizedWeekendSplits : 0)
    : 0;
  const cost =
    totalHard * 1000000 +
    12000 * spread * spread +
    2000 * variance +
    excessRunCost +
    600 * totalSoft +
    prefCost +
    holidayCost +
    10 * daySpread * daySpread;

  const stats: DoctorStats[] = doctors.map((doc, p) => ({
    doctorId: doc.id,
    weekdayCount: weekdayCount[p],
    saturdayCount: saturdayCount[p],
    holidayCount: holidayCount[p],
    totalDays: totalDays[p],
    weightedPoints: Math.round(weightedPoints[p] * 1000) / 1000,
    blocks: blocks[p],
    maxRunLength: maxRunLength[p],
    isolatedDays: isolatedDays[p],
    adjacentPairs: adjacentPairs[p],
    twoDayGapPairs: twoDayGapPairs[p],
    softOffViolations: softOffViolations[p],
    hardViolations: hardViolations[p],
  }));

  return {
    stats,
    spread,
    variance,
    holidaySpread,
    holidayDaySpread,
    weekendSplits,
    softViolations: totalSoft,
    hardViolations: totalHard,
    cost,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assignmentSignature(arr: Int32Array): string {
  return arr.join(',');
}

function hammingDistance(a: Int32Array, b: Int32Array): number {
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

export function solveSchedule(
  doctors: DoctorConfig[],
  days: DayConfig[],
  settings: ScheduleSettings,
  lockedAssignments: Record<number, string> = {},
  previousSolutions: Record<number, string>[] = [],
  seed = Date.now()
): SolveResult {
  const diagnostics = checkFeasibility(doctors, days, settings, lockedAssignments);
  if (diagnostics.length > 0) {
    return {
      solution: null,
      stats: [],
      diagnostics,
      isExhausted: false,
    };
  }

  const D = days.length;
  const P = doctors.length;
  const docIndex = new Map<string, number>();
  doctors.forEach((d, idx) => docIndex.set(d.id, idx));

  // Precompute eligibility matrix [D][P], soft flag [D][P], day weights [D]
  const eligible: number[][] = Array.from({ length: D }, () => []);
  const isEligibleBool: boolean[][] = Array.from({ length: D }, () => new Array(P).fill(false));
  const isSoftBool: boolean[][] = Array.from({ length: D }, () => new Array(P).fill(false));
  const dayWeights = new Float64Array(D);
  const lockedIdx = new Int32Array(D).fill(-1);
  const unlockedIndices: number[] = [];

  for (let i = 0; i < D; i++) {
    const dayCfg = days[i];
    dayWeights[i] =
      dayCfg.type === 'weekday'
        ? settings.weights.weekday
        : dayCfg.type === 'saturday'
          ? settings.weights.saturday
          : settings.weights.holiday;

    const lId = lockedAssignments[dayCfg.day];
    if (lId && docIndex.has(lId)) {
      const pIdx = docIndex.get(lId)!;
      lockedIdx[i] = pIdx;
      isEligibleBool[i][pIdx] = true;
      eligible[i].push(pIdx);
    } else {
      unlockedIndices.push(i);
      for (let p = 0; p < P; p++) {
        const res = validateAssignment(doctors[p], settings.year, settings.month, dayCfg.day);
        if (res.eligibleHard) {
          eligible[i].push(p);
          isEligibleBool[i][p] = true;
          isSoftBool[i][p] = res.softReasons.length > 0;
        }
      }
    }
  }

  // Per-doctor effective preference & consecutive cap
  const docPref = doctors.map((d) =>
    d.shiftPreference === 'inherit' ? settings.globalPreference : d.shiftPreference
  );
  const docCap = doctors.map((d) => d.maxConsecutive ?? settings.globalMaxConsecutive);

  const isOffDay = days.map((d) => d.type !== 'weekday');
  const useHolidayBalance = Boolean(settings.balanceHolidays);
  const keepWeekendIntact = useHolidayBalance && settings.globalPreference !== 'distributed';
  const offDayPairs: number[] = [];
  const pairEligible: number[][] = [];
  for (let i = 0; i < D - 1; i++) {
    if (isOffDay[i] && isOffDay[i + 1] && lockedIdx[i] === -1 && lockedIdx[i + 1] === -1) {
      const common = eligible[i].filter(
        (p) => isEligibleBool[i + 1][p] && docPref[p] !== 'distributed'
      );
      if (common.length >= 1) {
        offDayPairs.push(i);
        pairEligible.push(common);
      }
    }
  }

  // Fast incremental / exact evaluator on Int32Array
  const evalArray = (assign: Int32Array): number => {
    const wSum = new Float64Array(P);
    const holW = new Float64Array(P);
    const dSum = new Int32Array(P);
    const blk = new Int32Array(P);
    const iso = new Int32Array(P);
    const adj = new Int32Array(P);
    const gap2 = new Int32Array(P);
    let softCnt = 0;
    let excessCost = 0;
    let penalizedWeekendSplits = 0;

    let runP = -1;
    let runLen = 0;

    for (let i = 0; i < D; i++) {
      const p = assign[i];
      wSum[p] += dayWeights[i];
      if (isOffDay[i]) {
        holW[p] += dayWeights[i];
        if (
          i > 0 &&
          isOffDay[i - 1] &&
          assign[i - 1] !== p &&
          docPref[assign[i - 1]] !== 'distributed' &&
          docPref[p] !== 'distributed'
        ) {
          penalizedWeekendSplits++;
        }
      }
      dSum[p]++;
      if (isSoftBool[i][p]) softCnt++;

      if (p === runP) {
        runLen++;
      } else {
        if (runP >= 0) {
          if (runLen === 1) iso[runP]++;
          const cap = docCap[runP];
          if (cap > 0 && runLen > cap) {
            const diff = runLen - cap;
            excessCost += 4000 * diff * diff;
          }
        }
        runP = p;
        runLen = 1;
        blk[p]++;
      }

      if (i > 0 && assign[i - 1] === p) adj[p]++;
      if (i > 1 && assign[i - 2] === p) gap2[p]++;
    }
    if (runP >= 0) {
      if (runLen === 1) iso[runP]++;
      const cap = docCap[runP];
      if (cap > 0 && runLen > cap) {
        const diff = runLen - cap;
        excessCost += 4000 * diff * diff;
      }
    }

    let minW = Infinity;
    let maxW = -Infinity;
    let totalW = 0;
    let totalHolW = 0;
    let minD = Infinity;
    let maxD = -Infinity;
    let prefCost = 0;

    for (let p = 0; p < P; p++) {
      const w = wSum[p];
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
      totalW += w;
      totalHolW += holW[p];
      const d = dSum[p];
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;

      if (docPref[p] === 'consecutive') {
        prefCost += 75 * Math.max(0, blk[p] - 1) + 25 * iso[p];
      } else if (docPref[p] === 'distributed') {
        prefCost += 140 * adj[p] + 35 * gap2[p];
      }
    }

    const spread = Math.round((maxW - minW) * 1000) / 1000;
    const meanW = totalW / P;
    const meanHolW = totalHolW / P;
    let variance = 0;
    let holVar = 0;
    for (let p = 0; p < P; p++) {
      const diff = wSum[p] - meanW;
      variance += diff * diff;
      if (useHolidayBalance) {
        const hDiff = holW[p] - meanHolW;
        holVar += hDiff * hDiff;
      }
    }
    const daySpread = maxD - minD;
    const holidayCost = useHolidayBalance
      ? 65 * holVar + (keepWeekendIntact ? 620 * penalizedWeekendSplits : 0)
      : 0;

    return (
      12000 * spread * spread +
      2000 * variance +
      excessCost +
      600 * softCnt +
      prefCost +
      holidayCost +
      10 * daySpread * daySpread
    );
  };

  // Convert previousSolutions to Int32Array for duplicate/diversity checks
  const prevArrays: Int32Array[] = [];
  const prevSigs = new Set<string>();
  for (const prev of previousSolutions) {
    const arr = new Int32Array(D);
    let valid = true;
    for (let i = 0; i < D; i++) {
      const id = prev[days[i].day];
      const idx = id !== undefined ? docIndex.get(id) : undefined;
      if (idx === undefined) {
        valid = false;
        break;
      }
      arr[i] = idx;
    }
    if (valid) {
      prevArrays.push(arr);
      prevSigs.add(assignmentSignature(arr));
    }
  }

  const rng = mulberry32(seed);
  const candidates = new Map<string, { assign: Int32Array; cost: number }>();

  // If all days are locked, evaluate single assignment directly
  if (unlockedIndices.length === 0) {
    const arr = new Int32Array(lockedIdx);
    const sig = assignmentSignature(arr);
    const finalAssignments: Record<number, string> = {};
    for (let i = 0; i < D; i++) finalAssignments[days[i].day] = doctors[arr[i]].id;
    const evaluated = computeScheduleStats(doctors, days, settings, finalAssignments);
    return {
      solution: {
        id: `sol-${seed}`,
        assignments: finalAssignments,
        score: evaluated.cost,
        spread: evaluated.spread,
        softViolations: evaluated.softViolations,
        createdAt: Date.now(),
      },
      stats: evaluated.stats,
      diagnostics: [],
      isExhausted: prevSigs.has(sig),
    };
  }

  const RESTARTS = 60;
  const SA_STEPS = 2400;

  for (let restart = 0; restart < RESTARTS; restart++) {
    const cur = new Int32Array(D);
    const wTrack = new Float64Array(P);

    // Initialize locked days first
    for (let i = 0; i < D; i++) {
      if (lockedIdx[i] >= 0) {
        cur[i] = lockedIdx[i];
        wTrack[cur[i]] += dayWeights[i];
      } else {
        cur[i] = -1;
      }
    }

    // Alternating initialization strategy: greedy-fair or block-chunked
    const useBlockInit = restart % 2 === 0;
    let i = 0;
    while (i < D) {
      if (cur[i] >= 0) {
        i++;
        continue;
      }
      const cands = eligible[i];
      // Pick doctor with lowest current weight + small noise
      let chosen = cands[Math.floor(rng() * cands.length)];
      if (rng() < 0.75) {
        let bestVal = Infinity;
        for (const p of cands) {
          const val = wTrack[p] + (isSoftBool[i][p] ? 1.5 : 0) + rng() * 1.2;
          if (val < bestVal) {
            bestVal = val;
            chosen = p;
          }
        }
      }

      const pref = docPref[chosen];
      const cap = docCap[chosen] > 0 ? docCap[chosen] : 5;
      const targetChunk =
        useBlockInit && pref === 'consecutive'
          ? Math.min(cap, 2 + Math.floor(rng() * 3))
          : 1;

      let step = 0;
      while (i + step < D && step < targetChunk && cur[i + step] === -1 && isEligibleBool[i + step][chosen]) {
        cur[i + step] = chosen;
        wTrack[chosen] += dayWeights[i + step];
        step++;
      }
      i += Math.max(1, step);
    }

    let curCost = evalArray(cur);
    let bestLocal = new Int32Array(cur);
    let bestLocalCost = curCost;

    let temp = 1800;
    const cooling = 0.9965;

    const enablePairMove = keepWeekendIntact && offDayPairs.length > 0;
    const move1Thresh = enablePairMove ? 0.5 : 0.55;
    const move2Thresh = enablePairMove ? 0.78 : 0.85;
    const move3Thresh = enablePairMove ? 0.88 : 1.01;

    for (let step = 0; step < SA_STEPS && unlockedIndices.length > 0; step++) {
      const r = rng();

      if (r < move1Thresh || unlockedIndices.length < 2) {
        // Move 1: Single-day reassign
        const dayPos = unlockedIndices[Math.floor(rng() * unlockedIndices.length)];
        const cands = eligible[dayPos];
        if (cands.length <= 1) {
          temp *= cooling;
          continue;
        }
        const oldP = cur[dayPos];
        let newP = oldP;
        for (let tries = 0; tries < 4 && newP === oldP; tries++) {
          newP = cands[Math.floor(rng() * cands.length)];
        }
        if (newP === oldP) {
          temp *= cooling;
          continue;
        }
        cur[dayPos] = newP;
        const newCost = evalArray(cur);
        const delta = newCost - curCost;
        if (delta <= 0 || rng() < Math.exp(-delta / Math.max(temp, 0.5))) {
          curCost = newCost;
          if (curCost < bestLocalCost) {
            bestLocalCost = curCost;
            bestLocal = new Int32Array(cur);
          }
        } else {
          cur[dayPos] = oldP;
        }
      } else if (r < move2Thresh) {
        // Move 2: Two-day swap
        const d1 = unlockedIndices[Math.floor(rng() * unlockedIndices.length)];
        const d2 = unlockedIndices[Math.floor(rng() * unlockedIndices.length)];
        if (d1 === d2 || cur[d1] === cur[d2]) {
          temp *= cooling;
          continue;
        }
        const p1 = cur[d1];
        const p2 = cur[d2];
        if (!isEligibleBool[d1][p2] || !isEligibleBool[d2][p1]) {
          temp *= cooling;
          continue;
        }
        cur[d1] = p2;
        cur[d2] = p1;
        const newCost = evalArray(cur);
        const delta = newCost - curCost;
        if (delta <= 0 || rng() < Math.exp(-delta / Math.max(temp, 0.5))) {
          curCost = newCost;
          if (curCost < bestLocalCost) {
            bestLocalCost = curCost;
            bestLocal = new Int32Array(cur);
          }
        } else {
          cur[d1] = p1;
          cur[d2] = p2;
        }
      } else if (r < move3Thresh) {
        // Move 3: Boundary slide (copy left or right neighbor)
        const dayPos = unlockedIndices[Math.floor(rng() * unlockedIndices.length)];
        const oldP = cur[dayPos];
        const neighborPos =
          dayPos === 0
            ? 1
            : dayPos === D - 1
              ? D - 2
              : rng() < 0.5
                ? dayPos - 1
                : dayPos + 1;
        if (neighborPos < 0 || neighborPos >= D) {
          temp *= cooling;
          continue;
        }
        const newP = cur[neighborPos];
        if (newP === oldP || !isEligibleBool[dayPos][newP]) {
          temp *= cooling;
          continue;
        }
        cur[dayPos] = newP;
        const newCost = evalArray(cur);
        const delta = newCost - curCost;
        if (delta <= 0 || rng() < Math.exp(-delta / Math.max(temp, 0.5))) {
          curCost = newCost;
          if (curCost < bestLocalCost) {
            bestLocalCost = curCost;
            bestLocal = new Int32Array(cur);
          }
        } else {
          cur[dayPos] = oldP;
        }
      } else {
        // Move 4: Whole off-day pair reassign
        const pairIdx = Math.floor(rng() * offDayPairs.length);
        const d = offDayPairs[pairIdx];
        const cands = pairEligible[pairIdx];
        if (cands.length === 0) {
          temp *= cooling;
          continue;
        }
        const oldP1 = cur[d];
        const oldP2 = cur[d + 1];
        let newP = cands[Math.floor(rng() * cands.length)];
        for (let tries = 0; tries < 4 && oldP1 === newP && oldP2 === newP; tries++) {
          newP = cands[Math.floor(rng() * cands.length)];
        }
        if (oldP1 === newP && oldP2 === newP) {
          temp *= cooling;
          continue;
        }
        cur[d] = newP;
        cur[d + 1] = newP;
        const newCost = evalArray(cur);
        const delta = newCost - curCost;
        if (delta <= 0 || rng() < Math.exp(-delta / Math.max(temp, 0.5))) {
          curCost = newCost;
          if (curCost < bestLocalCost) {
            bestLocalCost = curCost;
            bestLocal = new Int32Array(cur);
          }
        } else {
          cur[d] = oldP1;
          cur[d + 1] = oldP2;
        }
      }

      temp *= cooling;
    }

    // Deterministic polish (1-day moves, 2-day swaps, and whole weekend pair moves until local minimum)
    let improved = true;
    let polishIter = 0;
    while (improved && polishIter < 12) {
      improved = false;
      polishIter++;

      for (const idx of unlockedIndices) {
        const oldP = bestLocal[idx];
        for (const cand of eligible[idx]) {
          if (cand === oldP) continue;
          bestLocal[idx] = cand;
          const c = evalArray(bestLocal);
          if (c < bestLocalCost - 1e-6) {
            bestLocalCost = c;
            improved = true;
            break;
          } else {
            bestLocal[idx] = oldP;
          }
        }
      }

      for (let a = 0; a < unlockedIndices.length; a++) {
        const d1 = unlockedIndices[a];
        for (let b = a + 1; b < unlockedIndices.length; b++) {
          const d2 = unlockedIndices[b];
          const p1 = bestLocal[d1];
          const p2 = bestLocal[d2];
          if (p1 === p2) continue;
          if (!isEligibleBool[d1][p2] || !isEligibleBool[d2][p1]) continue;
          bestLocal[d1] = p2;
          bestLocal[d2] = p1;
          const c = evalArray(bestLocal);
          if (c < bestLocalCost - 1e-6) {
            bestLocalCost = c;
            improved = true;
          } else {
            bestLocal[d1] = p1;
            bestLocal[d2] = p2;
          }
        }
      }

      if (enablePairMove) {
        for (let k = 0; k < offDayPairs.length; k++) {
          const d = offDayPairs[k];
          const oldP1 = bestLocal[d];
          const oldP2 = bestLocal[d + 1];
          for (const cand of pairEligible[k]) {
            if (oldP1 === cand && oldP2 === cand) continue;
            bestLocal[d] = cand;
            bestLocal[d + 1] = cand;
            const c = evalArray(bestLocal);
            if (c < bestLocalCost - 1e-6) {
              bestLocalCost = c;
              improved = true;
              break;
            } else {
              bestLocal[d] = oldP1;
              bestLocal[d + 1] = oldP2;
            }
          }
        }
      }
    }

    const sig = assignmentSignature(bestLocal);
    const existing = candidates.get(sig);
    if (!existing || bestLocalCost < existing.cost) {
      candidates.set(sig, { assign: bestLocal, cost: bestLocalCost });
    }
  }

  const sorted = Array.from(candidates.values()).sort((a, b) => a.cost - b.cost);
  const globalBestCost = sorted[0].cost;

  // Select diverse unseen solution
  const unseen = sorted.filter((c) => !prevSigs.has(assignmentSignature(c.assign)));
  let picked = sorted[0];
  let isExhausted = false;

  if (unseen.length === 0) {
    isExhausted = true;
  } else if (prevArrays.length === 0) {
    picked = unseen[0];
  } else {
    // Prefer near-optimal solutions (within +1500 cost) that differ by >= 3 days from all previous solutions
    const nearBest = unseen.filter((c) => c.cost <= globalBestCost + 1500);
    const pool = nearBest.length > 0 ? nearBest : unseen;

    let bestDiverse = pool[0];
    let bestScore = -Infinity;

    for (const item of pool) {
      let minHamming = Infinity;
      for (const prev of prevArrays) {
        const h = hammingDistance(item.assign, prev);
        if (h < minHamming) minHamming = h;
      }
      // Reward distance >= 3 while preferring lower cost
      const bonus = minHamming >= 3 ? 500 : minHamming * 100;
      const rankScore = bonus - (item.cost - globalBestCost) * 0.5 + minHamming * 10;
      if (rankScore > bestScore) {
        bestScore = rankScore;
        bestDiverse = item;
      }
    }
    picked = bestDiverse;
  }

  const finalAssignments: Record<number, string> = {};
  for (let i = 0; i < D; i++) {
    finalAssignments[days[i].day] = doctors[picked.assign[i]].id;
  }

  const evaluated = computeScheduleStats(doctors, days, settings, finalAssignments);

  return {
    solution: {
      id: `sol-${seed}`,
      assignments: finalAssignments,
      score: evaluated.cost,
      spread: evaluated.spread,
      softViolations: evaluated.softViolations,
      createdAt: Date.now(),
    },
    stats: evaluated.stats,
    diagnostics: [],
    isExhausted,
  };
}
