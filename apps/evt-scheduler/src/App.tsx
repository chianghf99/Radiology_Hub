import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FolderDown,
  FolderUp,
  RotateCcw,
} from 'lucide-react';
import { DoctorConfigPanel } from './components/DoctorConfigPanel';
import { GlobalPrefPanel } from './components/GlobalPrefPanel';
import { HolidayCalendarPanel } from './components/HolidayCalendarPanel';
import { ScheduleResultPanel } from './components/ScheduleResultPanel';
import { createDefaultDoctors } from './data/defaultDoctors';
import {
  HOLIDAY_DATA_VERSION,
  generateDefaultMonthDays,
  getDaysInMonth,
} from './data/taiwanHolidays';
import { exportScheduleToExcel, getExportFilename } from './excel/exporter';
import { importFromExistingExcel } from './excel/importer';
import { solveSchedule } from './solver/scheduler';
import type {
  DayConfig,
  DoctorConfig,
  FeasibilityIssue,
  ScheduleSettings,
  ScheduleSolution,
} from './types';

const STORAGE_KEY = 'evt-scheduler-state-v1';
const DOCTOR_DEFAULTS_VERSION = 'mmh-doc-v2';

interface MonthSavedRules {
  days?: DayConfig[];
  docUnavailable?: Record<string, number[]>;
  docAllowed?: Record<string, number[]>;
  docNoteOverride?: Record<string, string | undefined>;
  lockedAssignments?: Record<number, string>;
}

interface PersistedState {
  doctors: DoctorConfig[];
  settings: ScheduleSettings;
  months: Record<string, MonthSavedRules>;
  holidayDataVersion?: string;
  doctorDefaultsVersion?: string;
}

function shouldRefreshCachedMonthDays(ym: string): boolean {
  return ym === '2026-12' || ym.startsWith('2027-') || ym === '2028-01';
}

function getNextMonthYM(): { year: number; month: number } {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { year: next.getFullYear(), month: next.getMonth() + 1 };
}

function ymKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function sanitizeLockedAssignments(
  raw: Record<number | string, string> | undefined,
  doctors: DoctorConfig[],
  maxDay: number
): Record<number, string> {
  if (!raw || typeof raw !== 'object') return {};
  const validDocIds = new Set(doctors.map((d) => d.id));
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const dayNum = Number(k);
    if (
      Number.isInteger(dayNum) &&
      dayNum >= 1 &&
      dayNum <= maxDay &&
      typeof v === 'string' &&
      validDocIds.has(v)
    ) {
      out[dayNum] = v;
    }
  }
  return out;
}

function loadInitialState(): {
  doctors: DoctorConfig[];
  settings: ScheduleSettings;
  days: DayConfig[];
  lockedAssignments: Record<number, string>;
  monthsCache: Record<string, MonthSavedRules>;
} {
  const { year: defY, month: defM } = getNextMonthYM();
  const defaultSettings: ScheduleSettings = {
    year: defY,
    month: defM,
    weights: { weekday: 1, saturday: 1.5, holiday: 2 },
    globalPreference: 'consecutive',
    globalMaxConsecutive: 5,
    compact5WeekLayout: true,
    treatLongWeekendSatAsHoliday: true,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (Array.isArray(parsed.doctors) && parsed.doctors.length >= 2 && parsed.settings) {
        const s: ScheduleSettings = { ...defaultSettings, ...parsed.settings };
        const rawMonths = parsed.months ?? {};
        const needsHolidayMigration = parsed.holidayDataVersion !== HOLIDAY_DATA_VERSION;
        const migratedMonths: Record<string, MonthSavedRules> = {};
        for (const [mKey, mVal] of Object.entries(rawMonths)) {
          if (needsHolidayMigration && shouldRefreshCachedMonthDays(mKey)) {
            const { days: _staleDays, ...restRule } = mVal;
            migratedMonths[mKey] = restRule;
          } else {
            migratedMonths[mKey] = mVal;
          }
        }
        const key = ymKey(s.year, s.month);
        const mRule = migratedMonths[key];
        const days =
          mRule?.days && mRule.days.length === getDaysInMonth(s.year, s.month)
            ? mRule.days
            : generateDefaultMonthDays(s.year, s.month, s.treatLongWeekendSatAsHoliday);
        const needsDoctorMigration = parsed.doctorDefaultsVersion !== DOCTOR_DEFAULTS_VERSION;
        const docs = parsed.doctors.map((d) => {
          const shouldAddTueOff =
            needsDoctorMigration &&
            (d.id === 'doc-1' || d.name === '黃俊肇') &&
            (!d.fixedOffWeekdays || d.fixedOffWeekdays.length === 0);
          return {
            ...d,
            fixedOffWeekdays: shouldAddTueOff ? [2] : (d.fixedOffWeekdays ?? []),
            fixedOffMode: shouldAddTueOff ? 'hard' : (d.fixedOffMode ?? 'hard'),
            unavailableDays: mRule?.docUnavailable?.[d.id] ?? d.unavailableDays ?? [],
            allowedDays: mRule?.docAllowed?.[d.id] ?? d.allowedDays ?? [],
            noteOverride: mRule?.docNoteOverride?.[d.id] ?? d.noteOverride,
          };
        });
        return {
          doctors: docs,
          settings: s,
          days,
          lockedAssignments: sanitizeLockedAssignments(mRule?.lockedAssignments, docs, days.length),
          monthsCache: migratedMonths,
        };
      }
    }
  } catch {
    // ignore corrupted localStorage
  }

  return {
    doctors: createDefaultDoctors(),
    settings: defaultSettings,
    days: generateDefaultMonthDays(defY, defM, true),
    lockedAssignments: {},
    monthsCache: {},
  };
}

export function App() {
  const initial = useRef(loadInitialState()).current;

  const [doctors, setDoctors] = useState<DoctorConfig[]>(initial.doctors);
  const [settings, setSettings] = useState<ScheduleSettings>(initial.settings);
  const [days, setDays] = useState<DayConfig[]>(initial.days);
  const [monthsCache, setMonthsCache] = useState<Record<string, MonthSavedRules>>(
    initial.monthsCache
  );

  const [solutions, setSolutions] = useState<ScheduleSolution[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [lockedAssignments, setLockedAssignments] = useState<Record<number, string>>(
    initial.lockedAssignments
  );
  const [diagnostics, setDiagnostics] = useState<FeasibilityIssue[]>([]);
  const [exhaustedMsg, setExhaustedMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const excelInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 3500);
  };

  // Auto-persist to localStorage
  useEffect(() => {
    const key = ymKey(settings.year, settings.month);
    const updatedMonth: MonthSavedRules = {
      days,
      docUnavailable: Object.fromEntries(doctors.map((d) => [d.id, d.unavailableDays])),
      docAllowed: Object.fromEntries(doctors.map((d) => [d.id, d.allowedDays])),
      docNoteOverride: Object.fromEntries(doctors.map((d) => [d.id, d.noteOverride])),
      lockedAssignments,
    };
    const nextCache = { ...monthsCache, [key]: updatedMonth };
    try {
      const payload: PersistedState = {
        doctors,
        settings,
        months: nextCache,
        holidayDataVersion: HOLIDAY_DATA_VERSION,
        doctorDefaultsVersion: DOCTOR_DEFAULTS_VERSION,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [doctors, settings, days, lockedAssignments, monthsCache]);

  const switchMonth = (targetYear: number, targetMonth: number) => {
    const curKey = ymKey(settings.year, settings.month);
    const savedCur: MonthSavedRules = {
      days,
      docUnavailable: Object.fromEntries(doctors.map((d) => [d.id, d.unavailableDays])),
      docAllowed: Object.fromEntries(doctors.map((d) => [d.id, d.allowedDays])),
      docNoteOverride: Object.fromEntries(doctors.map((d) => [d.id, d.noteOverride])),
      lockedAssignments,
    };
    const nextCache = { ...monthsCache, [curKey]: savedCur };
    setMonthsCache(nextCache);

    const nextKey = ymKey(targetYear, targetMonth);
    const nextSaved = nextCache[nextKey];
    const nextDays =
      nextSaved?.days && nextSaved.days.length === getDaysInMonth(targetYear, targetMonth)
        ? nextSaved.days
        : generateDefaultMonthDays(targetYear, targetMonth, settings.treatLongWeekendSatAsHoliday);

    setSettings((prev) => ({ ...prev, year: targetYear, month: targetMonth }));
    setDays(nextDays);
    setDoctors((prev) =>
      prev.map((d) => ({
        ...d,
        unavailableDays: nextSaved?.docUnavailable?.[d.id] ?? [],
        allowedDays: nextSaved?.docAllowed?.[d.id] ?? [],
        noteOverride: nextSaved?.docNoteOverride?.[d.id] ?? undefined,
      }))
    );
    setSolutions([]);
    setActiveIdx(0);
    setLockedAssignments(
      sanitizeLockedAssignments(nextSaved?.lockedAssignments, doctors, nextDays.length)
    );
    setDiagnostics([]);
    setExhaustedMsg(null);
  };

  const stepMonth = (delta: number) => {
    const dt = new Date(settings.year, settings.month - 1 + delta, 1);
    switchMonth(dt.getFullYear(), dt.getMonth() + 1);
  };

  const handleUpdateDay = (dayNum: number, patch: Partial<DayConfig>) => {
    setDays((prev) => prev.map((d) => (d.day === dayNum ? { ...d, ...patch } : d)));
  };

  const handleUpdateSettings = (patch: Partial<ScheduleSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (
        patch.treatLongWeekendSatAsHoliday !== undefined &&
        patch.treatLongWeekendSatAsHoliday !== prev.treatLongWeekendSatAsHoliday
      ) {
        setDays(generateDefaultMonthDays(next.year, next.month, next.treatLongWeekendSatAsHoliday));
      }
      return next;
    });
  };

  const handleResetHolidays = () => {
    setDays(
      generateDefaultMonthDays(
        settings.year,
        settings.month,
        settings.treatLongWeekendSatAsHoliday
      )
    );
    showToast('已重設為內建台灣國定假日');
  };

  const handleGenerateInitial = () => {
    setExhaustedMsg(null);
    const res = solveSchedule(
      doctors,
      days,
      settings,
      lockedAssignments,
      [],
      Date.now()
    );
    setDiagnostics(res.diagnostics);
    if (res.solution) {
      setSolutions([res.solution]);
      setActiveIdx(0);
    } else {
      setSolutions([]);
    }
  };

  const handleGenerateNext = () => {
    setExhaustedMsg(null);
    const prevAssignments = solutions.map((s) => s.assignments);
    const res = solveSchedule(
      doctors,
      days,
      settings,
      lockedAssignments,
      prevAssignments,
      Date.now() + solutions.length * 7919
    );
    setDiagnostics(res.diagnostics);
    if (!res.solution) return;

    if (res.isExhausted) {
      setExhaustedMsg('已找不到更多不重複的最佳解，已顯示目前最佳方案。');
      return;
    }

    const nextList = [...solutions, res.solution];
    setSolutions(nextList);
    setActiveIdx(nextList.length - 1);
  };

  const handleManualChangeDay = (dayNum: number, doctorId: string) => {
    const hasSolution = Boolean(solutions[activeIdx]);
    if (!hasSolution) {
      // Pre-bind mode before generating a schedule: selecting a doctor binds & locks that day
      setLockedAssignments((prev) => ({ ...prev, [dayNum]: doctorId }));
      return;
    }
    setSolutions((prev) =>
      prev.map((sol, idx) =>
        idx === activeIdx
          ? {
              ...sol,
              assignments: { ...sol.assignments, [dayNum]: doctorId },
            }
          : sol
      )
    );
    if (lockedAssignments[dayNum]) {
      setLockedAssignments((prev) => ({ ...prev, [dayNum]: doctorId }));
    }
  };

  const handleQuickBindDay = (dayNum: number, doctorId: string) => {
    const isSameLocked = lockedAssignments[dayNum] === doctorId;
    if (isSameLocked) {
      setLockedAssignments((prev) => {
        const copy = { ...prev };
        delete copy[dayNum];
        return copy;
      });
      return;
    }
    setLockedAssignments((prev) => ({ ...prev, [dayNum]: doctorId }));
    if (solutions[activeIdx]) {
      setSolutions((prev) =>
        prev.map((sol, idx) =>
          idx === activeIdx
            ? {
                ...sol,
                assignments: { ...sol.assignments, [dayNum]: doctorId },
              }
            : sol
        )
      );
    }
  };

  const handleClearLockDay = (dayNum: number) => {
    setLockedAssignments((prev) => {
      if (!prev[dayNum]) return prev;
      const copy = { ...prev };
      delete copy[dayNum];
      return copy;
    });
  };

  const handleToggleLockDay = (dayNum: number) => {
    const activeSol = solutions[activeIdx];
    if (!activeSol) {
      handleClearLockDay(dayNum);
      return;
    }
    setLockedAssignments((prev) => {
      if (prev[dayNum]) {
        const copy = { ...prev };
        delete copy[dayNum];
        return copy;
      }
      const docId = activeSol.assignments[dayNum];
      return docId ? { ...prev, [dayNum]: docId } : prev;
    });
  };

  const handleExportExcel = async () => {
    const activeSol = solutions[activeIdx];
    if (!activeSol) return;
    setIsExporting(true);
    try {
      const bytes = await exportScheduleToExcel(doctors, days, settings, activeSol.assignments);
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = getExportFilename(settings.year, settings.month);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`已匯出 ${a.download}`);
    } catch (err) {
      showToast(`匯出失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportExcel = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const imported = await importFromExistingExcel(buf, settings.year, settings.month);
      setDoctors(imported.doctors);
      if (imported.year && imported.month) {
        setSettings((prev) => ({ ...prev, year: imported.year!, month: imported.month! }));
        setDays(
          generateDefaultMonthDays(
            imported.year,
            imported.month,
            settings.treatLongWeekendSatAsHoliday
          )
        );
      }
      setSolutions([]);
      setLockedAssignments({});
      setDiagnostics([]);
      showToast(`已匯入 ${file.name}（${imported.doctors.length} 位醫師名單與休假）`);
    } catch (err) {
      showToast(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExportJson = () => {
    const payload = { doctors, settings, days, lockedAssignments };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EVT排班設定_${settings.year}${String(settings.month).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (file: File) => {
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as {
        doctors?: DoctorConfig[];
        settings?: ScheduleSettings;
        days?: DayConfig[];
        lockedAssignments?: Record<number, string>;
      };
      const nextDocs = Array.isArray(parsed.doctors) ? parsed.doctors : doctors;
      const nextDays = Array.isArray(parsed.days) ? parsed.days : days;
      if (Array.isArray(parsed.doctors)) setDoctors(parsed.doctors);
      if (parsed.settings) setSettings(parsed.settings);
      if (Array.isArray(parsed.days)) setDays(parsed.days);
      setSolutions([]);
      setLockedAssignments(
        sanitizeLockedAssignments(parsed.lockedAssignments, nextDocs, nextDays.length)
      );
      showToast(`已載入設定檔 ${file.name}`);
    } catch {
      showToast('設定檔格式錯誤');
    }
  };

  const handleResetDefaults = () => {
    const defDocs = createDefaultDoctors();
    setDoctors(defDocs);
    setDays(
      generateDefaultMonthDays(
        settings.year,
        settings.month,
        settings.treatLongWeekendSatAsHoliday
      )
    );
    setSolutions([]);
    setLockedAssignments({});
    setDiagnostics([]);
    showToast('已恢復預設 6 位醫師名單與當月假日');
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <a
              href="../index.html"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              ← 返回首頁
            </a>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600 font-bold text-white shadow-sm">
              EVT
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">EVT 取栓排班工具</h1>
              <p className="text-[11px] text-slate-500">
                Radiology Hub｜自動計算加權平均、淡水輪轉與原版 Excel 匯出
              </p>
            </div>
          </div>

          {/* Month Selector */}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="rounded p-1.5 text-slate-600 hover:bg-white hover:shadow-sm"
              title="上個月"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              value={settings.year}
              onChange={(e) => switchMonth(Number(e.target.value), settings.month)}
              className="rounded bg-transparent px-1.5 py-1 text-sm font-bold text-slate-800 focus:outline-none"
            >
              {[2025, 2026, 2027, 2028, 2029].map((y) => (
                <option key={y} value={y}>
                  {y} 年
                </option>
              ))}
            </select>
            <select
              value={settings.month}
              onChange={(e) => switchMonth(settings.year, Number(e.target.value))}
              className="rounded bg-transparent px-1.5 py-1 text-sm font-bold text-slate-800 focus:outline-none"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {m} 月
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="rounded p-1.5 text-slate-600 hover:bg-white hover:shadow-sm"
              title="下個月"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Import / Export Config Actions */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportExcel(f);
                e.target.value = '';
              }}
            />
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportJson(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              匯入舊 EVT Excel
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderDown className="h-3.5 w-3.5 text-sky-600" />
              備份設定
            </button>
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderUp className="h-3.5 w-3.5 text-sky-600" />
              還原設定
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
              title="恢復預設名單"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重設
            </button>
          </div>
        </div>
      </header>

      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toastMsg}
        </div>
      )}

      {/* Main 2-column workspace */}
      <main className="mx-auto grid max-w-[1440px] grid-cols-1 gap-5 p-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5 xl:col-span-4">
          <HolidayCalendarPanel
            days={days}
            settings={settings}
            doctorCount={doctors.length}
            onUpdateDay={handleUpdateDay}
            onResetHolidays={handleResetHolidays}
            onUpdateSettings={handleUpdateSettings}
          />
          <GlobalPrefPanel settings={settings} onUpdateSettings={handleUpdateSettings} />
          <DoctorConfigPanel
            doctors={doctors}
            days={days}
            year={settings.year}
            month={settings.month}
            onChangeDoctors={setDoctors}
          />
        </div>

        <div className="lg:col-span-7 xl:col-span-8">
          <ScheduleResultPanel
            doctors={doctors}
            days={days}
            settings={settings}
            solutions={solutions}
            activeIdx={activeIdx}
            lockedAssignments={lockedAssignments}
            diagnostics={diagnostics}
            exhaustedMsg={exhaustedMsg}
            isExporting={isExporting}
            onGenerateInitial={handleGenerateInitial}
            onGenerateNext={handleGenerateNext}
            onSelectHistory={setActiveIdx}
            onManualChangeDay={handleManualChangeDay}
            onQuickBindDay={handleQuickBindDay}
            onClearLockDay={handleClearLockDay}
            onToggleLockDay={handleToggleLockDay}
            onClearAllLocks={() => setLockedAssignments({})}
            onExportExcel={handleExportExcel}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
