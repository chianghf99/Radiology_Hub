import { getIsoWeekday } from '../data/taiwanHolidays';
import type { DayConfig } from '../types';

export interface CalendarSlot {
  weekIdx: number; // 0..4 (or 0..5 if compact5WeekLayout=false)
  colIdx: number; // 0..6 (Mon..Sun)
  dayCfg: DayConfig | null;
  isLabelSlot: boolean; // true if this empty cell holds "台北" / "淡水" labels
}

export interface CalendarGridLayout {
  numWeeks: number; // 5 normally (or 6 if compact5WeekLayout=false and month spans 6 weeks)
  grid: CalendarSlot[][]; // [weekIdx][colIdx]
}

export function buildCalendarGridLayout(
  year: number,
  month: number,
  days: DayConfig[],
  compact5WeekLayout: boolean
): CalendarGridLayout {
  const firstWd = getIsoWeekday(year, month, 1); // 1=Mon .. 7=Sun
  const startOffset = firstWd - 1; // 0..6
  const totalSlotsNeeded = startOffset + days.length;
  const naturalWeeks = Math.ceil(totalSlotsNeeded / 7);
  const numWeeks = compact5WeekLayout ? 5 : Math.max(5, naturalWeeks);

  const grid: CalendarSlot[][] = Array.from({ length: numWeeks }, (_, w) =>
    Array.from({ length: 7 }, (_, c) => ({
      weekIdx: w,
      colIdx: c,
      dayCfg: null,
      isLabelSlot: false,
    }))
  );

  for (const dayCfg of days) {
    const pos = startOffset + (dayCfg.day - 1);
    let w = Math.floor(pos / 7);
    const c = pos % 7;
    if (compact5WeekLayout && w >= 5) {
      // Fold days 30/31 from week 5 back into week 0 (matching EVT班202603 / 202608)
      w = 0;
    }
    grid[w][c].dayCfg = dayCfg;
  }

  // Place "台北" / "淡水" label in first empty column of Week 0,
  // or if Week 0 has no empty cells (Monday-start month like 2026/06), last empty column of Week 4.
  let placed = false;
  for (let c = 0; c < 7; c++) {
    if (!grid[0][c].dayCfg) {
      grid[0][c].isLabelSlot = true;
      placed = true;
      break;
    }
  }
  if (!placed) {
    const fallbackWeek = numWeeks - 1;
    for (let c = 6; c >= 0; c--) {
      if (!grid[fallbackWeek][c].dayCfg) {
        grid[fallbackWeek][c].isLabelSlot = true;
        placed = true;
        break;
      }
    }
  }

  return { numWeeks, grid };
}
