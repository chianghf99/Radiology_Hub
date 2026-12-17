import { getDaysInMonth } from '../data/taiwanHolidays';
import type { DoctorConfig } from '../types';

export interface ParsedRuleResult {
  unavailableDays: number[];
  allowedDays: number[];
  fixedOffWeekdays: number[];
  hasAllowedRule: boolean;
  hasUnavailableRule: boolean;
  hasFixedWeekdayRule: boolean;
}

function daysBetweenDateInTargetMonth(
  m1: number,
  d1: number,
  m2: number,
  d2: number,
  targetYear: number,
  targetMonth: number
): number[] {
  // Handle year wrap e.g. 12/28 - 1/03 when targetMonth is 1 or 12
  let y1 = targetYear;
  let y2 = targetYear;
  if (targetMonth === 1 && m1 === 12) y1 = targetYear - 1;
  if (targetMonth === 12 && m2 === 1) y2 = targetYear + 1;
  if (m1 > m2 && y1 === y2) {
    if (targetMonth <= m2) y1 = targetYear - 1;
    else y2 = targetYear + 1;
  }

  const start = new Date(y1, m1 - 1, d1);
  const end = new Date(y2, m2 - 1, d2);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [];
  }

  const out: number[] = [];
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 120) {
    if (cursor.getFullYear() === targetYear && cursor.getMonth() + 1 === targetMonth) {
      out.push(cursor.getDate());
    }
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }
  return out;
}

function parseDateTokens(segment: string, year: number, month: number): number[] {
  const maxDay = getDaysInMonth(year, month);
  const days = new Set<number>();

  // Normalize full-width / Chinese punctuation & separators
  let s = segment
    .replace(/～|~/g, '-')
    .replace(/[，、；;]/g, ',')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return [];

  // Special keywords: 前半 / 後半
  if (/前半/.test(s)) {
    for (let d = 1; d <= Math.min(15, maxDay); d++) days.add(d);
  }
  if (/後半/.test(s)) {
    for (let d = 16; d <= maxDay; d++) days.add(d);
  }

  // Handle dot-separated lists like "10/9.10.11.24.25.26" or "9.10.11"
  // Split by comma or "or"
  const chunks = s.split(/,|\bor\b/i).map((c) => c.trim()).filter(Boolean);

  let currentContextMonth = month;

  for (const chunk of chunks) {
    // Sub-split by '.' only when dots separate day numbers rather than floating numbers
    const subParts = chunk.includes('.') ? chunk.split('.').map((p) => p.trim()).filter(Boolean) : [chunk];

    for (const rawPart of subParts) {
      const part = rawPart.trim();
      if (!part) continue;

      // Range: [M1/]D1 - [M2/]D2
      const rangeMatch = part.match(/^(?:(\d{1,2})\s*\/\s*)?(\d{1,2})\s*-\s*(?:(\d{1,2})\s*\/\s*)?(\d{1,2})$/);
      if (rangeMatch) {
        const m1 = rangeMatch[1] ? Number(rangeMatch[1]) : currentContextMonth;
        const d1 = Number(rangeMatch[2]);
        const m2 = rangeMatch[3] ? Number(rangeMatch[3]) : m1;
        const d2 = Number(rangeMatch[4]);
        currentContextMonth = m2;
        for (const d of daysBetweenDateInTargetMonth(m1, d1, m2, d2, year, month)) {
          days.add(d);
        }
        continue;
      }

      // Single date: [M/]D
      const singleMatch = part.match(/^(?:(\d{1,2})\s*\/\s*)?(\d{1,2})$/);
      if (singleMatch) {
        const m = singleMatch[1] ? Number(singleMatch[1]) : currentContextMonth;
        const d = Number(singleMatch[2]);
        currentContextMonth = m;
        if (m === month && d >= 1 && d <= maxDay) {
          days.add(d);
        }
        continue;
      }

      // Fallback: extract embedded ranges or M/D patterns in noisy text
      const embeddedRange = /(?:\d{1,2}\/)?\d{1,2}\s*-\s*(?:\d{1,2}\/)?\d{1,2}/g;
      let matchedAny = false;
      const cleaned = part.replace(embeddedRange, (mStr) => {
        matchedAny = true;
        const rm = mStr.match(/^(?:(\d{1,2})\s*\/\s*)?(\d{1,2})\s*-\s*(?:(\d{1,2})\s*\/\s*)?(\d{1,2})$/);
        if (rm) {
          const m1 = rm[1] ? Number(rm[1]) : currentContextMonth;
          const d1 = Number(rm[2]);
          const m2 = rm[3] ? Number(rm[3]) : m1;
          const d2 = Number(rm[4]);
          currentContextMonth = m2;
          for (const d of daysBetweenDateInTargetMonth(m1, d1, m2, d2, year, month)) {
            days.add(d);
          }
        }
        return ' ';
      });
      const embeddedSingle = cleaned.match(/(?:(\d{1,2})\s*\/\s*)?(\d{1,2})/g);
      if (embeddedSingle && !matchedAny) {
        for (const tok of embeddedSingle) {
          const sm = tok.match(/^(?:(\d{1,2})\s*\/\s*)?(\d{1,2})$/);
          if (sm) {
            const m = sm[1] ? Number(sm[1]) : currentContextMonth;
            const d = Number(sm[2]);
            currentContextMonth = m;
            if (m === month && d >= 1 && d <= maxDay) {
              days.add(d);
            }
          }
        }
      }
    }
  }

  return Array.from(days).sort((a, b) => a - b);
}

/**
 * Parses notes like:
 * - "9/25-10/05, 10/9-10/15, 10/21-25"
 * - "10/9.10.11.24.25.26"
 * - "排10/1~10/8 (ex:W3)"
 * - "排4/9-14 or 4/17-21 (ex:W3)"
 * - "排前半，No8/14-16"
 */
export function parseQuickRuleText(rawText: string, year: number, month: number): ParsedRuleResult {
  const fixedOffSet = new Set<number>();
  let text = rawText.trim();

  // Extract (ex:W3) or W1,W3 etc.
  text = text.replace(/\(\s*ex\s*:\s*([^)]+)\)/gi, (_, inner: string) => {
    const matches = inner.match(/[wW]\s*([1-7])/g);
    if (matches) {
      for (const m of matches) {
        const num = Number(m.replace(/[^\d]/g, ''));
        if (num >= 1 && num <= 7) fixedOffSet.add(num);
      }
    }
    return '';
  });

  // Also detect Chinese weekday patterns like "固定週三較不方便"
  const zhWeekdayMap: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    日: 7,
    天: 7,
  };
  if (/週[一二三四五六日天]/.test(text)) {
    const m = text.match(/週([一二三四五六日天、,]+)/);
    if (m) {
      for (const ch of m[1]) {
        if (zhWeekdayMap[ch]) fixedOffSet.add(zhWeekdayMap[ch]);
      }
    }
  }

  // Separate "排..." (allowed) vs "No..." / "不排..." (unavailable)
  const findAffirmativePaiIdx = (s: string): number => {
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '排' && (i === 0 || !/[不免勿]/.test(s[i - 1]))) {
        return i;
      }
    }
    return -1;
  };

  let allowedSegment = '';
  let unavailableSegment = '';

  const noPrefixRe = /^(?:No\b|No(?=\s*:|\s*\d|\s*\/)|不排|不值班|休)\s*:?\s*/i;
  const noSplitIdx = text.search(/\bNo(?=\s*:|\s*\d|\s*\/)|\bNo\b|不排|不值班|休/i);
  const paiIdx = findAffirmativePaiIdx(text);

  if (paiIdx >= 0) {
    if (noSplitIdx > paiIdx) {
      allowedSegment = text.slice(paiIdx + 1, noSplitIdx);
      unavailableSegment = text.slice(noSplitIdx).replace(noPrefixRe, '');
    } else if (noSplitIdx >= 0 && noSplitIdx < paiIdx) {
      unavailableSegment = text.slice(noSplitIdx, paiIdx).replace(noPrefixRe, '');
      allowedSegment = text.slice(paiIdx + 1);
    } else {
      allowedSegment = text.slice(paiIdx + 1);
    }
  } else {
    unavailableSegment = text.replace(noPrefixRe, '');
  }

  const allowedDays = allowedSegment ? parseDateTokens(allowedSegment, year, month) : [];
  const unavailableDays = unavailableSegment ? parseDateTokens(unavailableSegment, year, month) : [];

  return {
    unavailableDays,
    allowedDays,
    fixedOffWeekdays: Array.from(fixedOffSet).sort((a, b) => a - b),
    hasAllowedRule: allowedDays.length > 0,
    hasUnavailableRule: unavailableDays.length > 0,
    hasFixedWeekdayRule: fixedOffSet.size > 0,
  };
}

export function formatDaysCompact(days: number[], month: number): string {
  if (days.length === 0) return '';
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);

  // Prefix first item with month/
  return `${month}/${ranges.join(', ')}`;
}

const WEEKDAY_NAMES_ZH = ['', '一', '二', '三', '四', '五', '六', '日'];

export function formatFixedWeekdaysForExcel(weekdays: number[]): string {
  if (weekdays.length === 0) return '';
  const sorted = Array.from(new Set(weekdays)).sort((a, b) => a - b);
  const labels = sorted.map((w) => WEEKDAY_NAMES_ZH[w]).filter(Boolean);
  return `固定週${labels.join('、')}較不方便`;
}

export function formatDoctorNoteForExcel(doc: DoctorConfig, month: number): string {
  if (doc.noteOverride && doc.noteOverride.trim() !== '') {
    return doc.noteOverride.trim();
  }
  const parts: string[] = [];
  if (doc.allowedDays.length > 0) {
    let str = `排${formatDaysCompact(doc.allowedDays, month)}`;
    if (doc.fixedOffWeekdays.length > 0) {
      str += ` (ex:${doc.fixedOffWeekdays.map((w) => `W${w}`).join(',')})`;
    }
    parts.push(str);
  }
  if (doc.unavailableDays.length > 0) {
    const compact = formatDaysCompact(doc.unavailableDays, month);
    parts.push(doc.allowedDays.length > 0 ? `No ${compact}` : compact);
  }
  return parts.join(', ');
}
