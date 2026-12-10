import type { DayConfig, DayType } from '../types';

interface HolidayEntry {
  label: string;
}

// 台灣國定假日（含 2025-2028，並與醫院既有 EVT 班表對齊）
// 格式: 'YYYY-MM-DD': { label }
const TAIWAN_HOLIDAYS: Record<string, HolidayEntry> = {
  // 2025
  '2025-01-01': { label: '' },
  '2025-01-28': { label: '除夕' },
  '2025-01-29': { label: '初一' },
  '2025-01-30': { label: '初二' },
  '2025-01-31': { label: '初三' },
  '2025-02-28': { label: '' },
  '2025-04-03': { label: '' },
  '2025-04-04': { label: '' },
  '2025-04-05': { label: '' },
  '2025-05-01': { label: '' },
  '2025-05-30': { label: '' },
  '2025-05-31': { label: '' },
  '2025-09-28': { label: '' },
  '2025-09-29': { label: '' },
  '2025-10-06': { label: '' },
  '2025-10-10': { label: '' },
  '2025-10-24': { label: '' },
  '2025-10-25': { label: '' },
  '2025-12-25': { label: '' },

  // 2026 (已核對 2026 EVT 實務班表)
  '2026-01-01': { label: '' },
  '2026-02-16': { label: '除夕' },
  '2026-02-17': { label: '初一' },
  '2026-02-18': { label: '初二' },
  '2026-02-19': { label: '初三' },
  '2026-02-27': { label: '' },
  '2026-02-28': { label: '' },
  '2026-04-03': { label: '' },
  '2026-04-04': { label: '' },
  '2026-04-05': { label: '' },
  '2026-04-06': { label: '' },
  '2026-05-01': { label: '' },
  '2026-06-19': { label: '' },
  '2026-09-25': { label: '' },
  '2026-09-28': { label: '' },
  '2026-10-09': { label: '' },
  '2026-10-10': { label: '' },
  '2026-10-26': { label: '' },
  '2026-12-25': { label: '' },

  // 2027
  '2027-01-01': { label: '' },
  '2027-02-05': { label: '除夕' },
  '2027-02-06': { label: '初一' },
  '2027-02-07': { label: '初二' },
  '2027-02-08': { label: '初三' },
  '2027-02-09': { label: '初四' },
  '2027-02-10': { label: '初五' },
  '2027-02-28': { label: '' },
  '2027-03-01': { label: '' },
  '2027-04-04': { label: '' },
  '2027-04-05': { label: '' },
  '2027-04-06': { label: '' },
  '2027-05-01': { label: '' },
  '2027-06-09': { label: '' },
  '2027-09-15': { label: '' },
  '2027-09-28': { label: '' },
  '2027-10-10': { label: '' },
  '2027-10-11': { label: '' },
  '2027-10-25': { label: '' },
  '2027-12-25': { label: '' },

  // 2028
  '2028-01-01': { label: '' },
  '2028-01-25': { label: '除夕' },
  '2028-01-26': { label: '初一' },
  '2028-01-27': { label: '初二' },
  '2028-01-28': { label: '初三' },
  '2028-02-28': { label: '' },
  '2028-04-04': { label: '' },
  '2028-05-01': { label: '' },
  '2028-05-28': { label: '' },
  '2028-09-28': { label: '' },
  '2028-10-03': { label: '' },
  '2028-10-10': { label: '' },
  '2028-10-25': { label: '' },
  '2028-12-25': { label: '' },
};

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Returns 1=週一 .. 7=週日
 */
export function getIsoWeekday(year: number, month: number, day: number): number {
  const jsDay = new Date(year, month - 1, day).getDay(); // 0=Sun .. 6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isOfficialHoliday(year: number, month: number, day: number): HolidayEntry | null {
  const dateObj = new Date(year, month - 1, day);
  const y = dateObj.getFullYear();
  const m = dateObj.getMonth() + 1;
  const d = dateObj.getDate();
  return TAIWAN_HOLIDAYS[formatYmd(y, m, d)] ?? null;
}

export function generateDefaultMonthDays(
  year: number,
  month: number,
  treatLongWeekendSatAsHoliday = true
): DayConfig[] {
  const total = getDaysInMonth(year, month);
  const result: DayConfig[] = [];

  for (let d = 1; d <= total; d++) {
    const wd = getIsoWeekday(year, month, d);
    const holiday = isOfficialHoliday(year, month, d);

    let type: DayType = 'weekday';
    let label = '';

    if (holiday) {
      type = 'holiday';
      label = holiday.label;
    } else if (wd === 7) {
      type = 'holiday';
    } else if (wd === 6) {
      type = 'saturday';
      if (treatLongWeekendSatAsHoliday) {
        // Check Friday (d-1) or Monday (d+1) even across month boundary
        const friDate = new Date(year, month - 1, d - 1);
        const monDate = new Date(year, month - 1, d + 1);
        const friHol = isOfficialHoliday(
          friDate.getFullYear(),
          friDate.getMonth() + 1,
          friDate.getDate()
        );
        const monHol = isOfficialHoliday(
          monDate.getFullYear(),
          monDate.getMonth() + 1,
          monDate.getDate()
        );
        if (friHol || monHol) {
          type = 'holiday';
        }
      }
    }

    result.push({ day: d, type, label });
  }

  return result;
}
