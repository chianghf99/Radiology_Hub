export type DayType = 'weekday' | 'saturday' | 'holiday';

export type ShiftPreference = 'inherit' | 'consecutive' | 'distributed' | 'none';

export type GlobalPreference = 'consecutive' | 'distributed' | 'none';

export interface DoctorConfig {
  id: string;
  name: string;
  color: string; // #RRGGBB
  unavailableDays: number[]; // 1..31
  allowedDays: number[]; // empty = unrestricted; non-empty = must only work on these days
  fixedOffWeekdays: number[]; // 1=週一 .. 7=週日
  fixedOffMode: 'hard' | 'soft';
  shiftPreference: ShiftPreference;
  maxConsecutive: number | null; // null = inherit global
  defaultBrushMode?: 'unavailable' | 'allowed';
  noteOverride?: string;
}

export interface DayConfig {
  day: number; // 1..31
  type: DayType;
  label: string; // e.g. "", "除夕", "初一"
}

export interface ScheduleSettings {
  year: number;
  month: number; // 1..12
  weights: {
    weekday: number;
    saturday: number;
    holiday: number;
  };
  globalPreference: GlobalPreference;
  globalMaxConsecutive: number;
  compact5WeekLayout: boolean;
  treatLongWeekendSatAsHoliday: boolean;
  balanceHolidays: boolean;
}

export interface ScheduleSolution {
  id: string;
  assignments: Record<number, string>; // day -> doctor.id (台北; 淡水 is cyclic next)
  score: number;
  spread: number;
  softViolations: number;
  createdAt: number;
}

export interface DoctorStats {
  doctorId: string;
  weekdayCount: number;
  saturdayCount: number;
  holidayCount: number;
  totalDays: number;
  weightedPoints: number;
  blocks: number;
  maxRunLength: number;
  isolatedDays: number;
  adjacentPairs: number;
  twoDayGapPairs: number;
  softOffViolations: number;
  hardViolations: number;
}

export interface DayEligibility {
  doctorId: string;
  eligibleHard: boolean;
  reasons: string[]; // hard reasons
  softReasons: string[]; // soft reasons
}

export interface FeasibilityIssue {
  day?: number;
  doctorId?: string;
  message: string;
}

export interface SolveResult {
  solution: ScheduleSolution | null;
  stats: DoctorStats[];
  diagnostics: FeasibilityIssue[];
  isExhausted: boolean;
}
