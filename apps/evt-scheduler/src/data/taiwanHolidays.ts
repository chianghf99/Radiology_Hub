import type { DayConfig, DayType } from '../types';

interface HolidayEntry {
  label: string;
}

// 變更內建醫院假日資料時遞增，讓已快取的 2026/12 與 2027 全年月份自動套用新假日權重
export const HOLIDAY_DATA_VERSION = 'mmh-116-v1';

// 已依「馬偕醫院白班人員上班日曆」逐日核對粉紅(國定假日/補假)與黃色(停診日)的年度；
// 這些年度的所有假日與週六停診日均已明列於下表，不再把白色正常門診週六誤升為假日。
const MMH_EXACT_CALENDAR_YEARS = new Set([2027]);

export function isMmhExactCalendarYear(year: number): boolean {
  return MMH_EXACT_CALENDAR_YEARS.has(year);
}

// 台灣國定假日（含 2025-2028，並與馬偕醫院上班日曆／既有 EVT 班表對齊）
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
  '2026-12-26': { label: '' }, // 停診日（馬偕 116 年上班日曆附註）

  // 2027（民國 116 年，已核對馬偕醫院 116 年 1-12 月白班人員上班日曆：粉紅國定假日/補假＋黃色停診日）
  '2027-01-01': { label: '' }, // 開國紀念日（粉紅）
  '2027-01-02': { label: '' }, // 停診日（黃色）
  '2027-02-04': { label: '小年夜' }, // 小年夜（粉紅）
  '2027-02-05': { label: '除夕' }, // 除夕（粉紅）
  '2027-02-06': { label: '初一' }, // 停診日（黃色）
  '2027-02-07': { label: '初二' }, // 週日（粉紅）
  '2027-02-08': { label: '初三' }, // 初三（粉紅）
  '2027-02-09': { label: '初四' }, // 初一補假（粉紅）
  '2027-02-10': { label: '初五' }, // 初二補假（粉紅）
  '2027-02-28': { label: '' }, // 和平紀念日（週日，粉紅）
  '2027-03-01': { label: '' }, // 和平紀念日補假（粉紅）
  '2027-04-04': { label: '' }, // 兒童節（週日，粉紅）
  '2027-04-05': { label: '' }, // 清明節（粉紅）
  '2027-04-06': { label: '' }, // 兒童節補假（粉紅）
  '2027-04-30': { label: '' }, // 勞動節補假（粉紅）
  '2027-05-01': { label: '' }, // 停診日（黃色）
  '2027-06-09': { label: '' }, // 端午節（粉紅）
  '2027-09-15': { label: '' }, // 中秋節（粉紅）
  '2027-09-28': { label: '' }, // 教師節（粉紅）
  '2027-10-10': { label: '' }, // 國慶日（週日，粉紅）
  '2027-10-11': { label: '' }, // 國慶日補假（粉紅）
  '2027-10-25': { label: '' }, // 臺灣光復節（粉紅）
  '2027-12-24': { label: '' }, // 行憲紀念日補假（粉紅）
  '2027-12-25': { label: '' }, // 停診日（黃色）
  '2027-12-31': { label: '' }, // 開國紀念日補假（粉紅）

  // 2028
  '2028-01-01': { label: '' }, // 停診日（馬偕 116 年上班日曆附註）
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
      if (treatLongWeekendSatAsHoliday && !MMH_EXACT_CALENDAR_YEARS.has(year)) {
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
