import { useState } from 'react';
import { Calendar, RotateCcw, SlidersHorizontal, Tag } from 'lucide-react';
import { getIsoWeekday, isMmhExactCalendarYear } from '../data/taiwanHolidays';
import type { DayConfig, DayType, ScheduleSettings } from '../types';

interface Props {
  days: DayConfig[];
  settings: ScheduleSettings;
  doctorCount: number;
  onUpdateDay: (day: number, patch: Partial<DayConfig>) => void;
  onResetHolidays: () => void;
  onUpdateSettings: (patch: Partial<ScheduleSettings>) => void;
}

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

const NEXT_TYPE: Record<DayType, DayType> = {
  weekday: 'saturday',
  saturday: 'holiday',
  holiday: 'weekday',
};

export function HolidayCalendarPanel({
  days,
  settings,
  doctorCount,
  onUpdateDay,
  onResetHolidays,
  onUpdateSettings,
}: Props) {
  const [editingLabelDay, setEditingLabelDay] = useState<number | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const firstWd = days.length > 0 ? getIsoWeekday(settings.year, settings.month, 1) : 1;
  const leadingBlanks = firstWd - 1;

  let wkCount = 0;
  let satCount = 0;
  let holCount = 0;
  for (const d of days) {
    if (d.type === 'weekday') wkCount++;
    else if (d.type === 'saturday') satCount++;
    else holCount++;
  }
  const totalWeight =
    wkCount * settings.weights.weekday +
    satCount * settings.weights.saturday +
    holCount * settings.weights.holiday;
  const avgWeight = doctorCount > 0 ? (totalWeight / doctorCount).toFixed(2) : '0';

  const openLabelEditor = (d: DayConfig, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingLabelDay(d.day);
    setLabelDraft(d.label);
  };

  const saveLabel = () => {
    if (editingLabelDay !== null) {
      onUpdateDay(editingLabelDay, { label: labelDraft.trim() });
      setEditingLabelDay(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-bold text-slate-800">醫院假日與點數權重微調</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            權重/排版
          </button>
          <button
            type="button"
            onClick={onResetHolidays}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
            title="重設為內建台灣國定假日"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重設國定假日
          </button>
        </div>
      </div>

      <p className="mt-2 text-xs text-slate-500">
        點擊日期切換：
        <span className="mx-1 font-medium text-slate-700">黑=平日(×{settings.weights.weekday})</span>
        <span className="mx-1 font-medium text-emerald-700">綠=週六(×{settings.weights.saturday})</span>
        <span className="mx-1 font-bold text-red-600">紅=假日(×{settings.weights.holiday})</span>
        ，點標籤可加註如「除夕」
      </p>
      {isMmhExactCalendarYear(settings.year) && (
        <p className="mt-1 text-[11px] text-rose-600">
          已依馬偕醫院 {settings.year - 1911} 年上班日曆套用：粉紅（國定假日／補假）與黃色（停診日）皆等同週日假日加權。
        </p>
      )}

      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_HEADERS.map((h) => (
          <div key={h} className="py-1 text-xs font-semibold text-slate-500">
            {h}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }).map((_, i) => (
          <div key={`blank-${i}`} />
        ))}
        {days.map((d) => {
          const styleClass =
            d.type === 'holiday'
              ? 'border-red-300 bg-red-50 text-red-600 font-bold'
              : d.type === 'saturday'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 font-semibold'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50';

          return (
            <div
              key={d.day}
              onClick={() => onUpdateDay(d.day, { type: NEXT_TYPE[d.type] })}
              className={`group relative cursor-pointer select-none rounded-lg border px-1 py-1.5 transition ${styleClass}`}
            >
              <div className="text-xs leading-tight">{d.day}</div>
              {d.label ? (
                <div className="mt-0.5 truncate text-[10px] leading-none">{d.label}</div>
              ) : (
                <div className="mt-0.5 h-[10px]" />
              )}
              <button
                type="button"
                onClick={(e) => openLabelEditor(d, e)}
                title="編輯節日標籤（例如：除夕）"
                className="absolute right-0.5 top-0.5 hidden rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 group-hover:block"
              >
                <Tag className="h-2.5 w-2.5" />
              </button>
            </div>
          );
        })}
      </div>

      {editingLabelDay !== null && (
        <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs">
          <span className="font-medium text-sky-900">
            {settings.month}/{editingLabelDay} 節日標籤：
          </span>
          <input
            type="text"
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveLabel()}
            placeholder="例如：除夕、初一（留空清除）"
            className="flex-1 rounded border border-sky-300 bg-white px-2 py-1 text-xs focus:border-sky-500 focus:outline-none"
            autoFocus
          />
          <button
            type="button"
            onClick={saveLabel}
            className="rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-700"
          >
            確定
          </button>
          <button
            type="button"
            onClick={() => setEditingLabelDay(null)}
            className="rounded px-2 py-1 text-slate-600 hover:bg-sky-100"
          >
            取消
          </button>
        </div>
      )}

      {showAdvanced && (
        <div className="mt-3 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-slate-600">平日點數</span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={settings.weights.weekday}
                onChange={(e) =>
                  onUpdateSettings({
                    weights: { ...settings.weights, weekday: Number(e.target.value) || 0 },
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </label>
            <label className="block">
              <span className="text-slate-600">週六點數</span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={settings.weights.saturday}
                onChange={(e) =>
                  onUpdateSettings({
                    weights: { ...settings.weights, saturday: Number(e.target.value) || 0 },
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </label>
            <label className="block">
              <span className="text-slate-600">假日點數</span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={settings.weights.holiday}
                onChange={(e) =>
                  onUpdateSettings({
                    weights: { ...settings.weights, holiday: Number(e.target.value) || 0 },
                  })
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={settings.treatLongWeekendSatAsHoliday}
              onChange={(e) =>
                onUpdateSettings({ treatLongWeekendSatAsHoliday: e.target.checked })
              }
              className="rounded border-slate-300"
            />
            連假期間的週六自動設為假日 (×{settings.weights.holiday})
          </label>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={settings.compact5WeekLayout}
              onChange={(e) => onUpdateSettings({ compact5WeekLayout: e.target.checked })}
              className="rounded border-slate-300"
            />
            6 週月份維持 5 週折疊版面（30/31 號折回第 1 週，對齊原 Excel 排版）
          </label>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
        <span>
          共 <strong>{days.length}</strong> 天（平日 {wkCount} / 週六 {satCount} / 假日 {holCount}）
        </span>
        <span>
          總點數 <strong>{totalWeight}</strong>（每人平均 <strong>{avgWeight}</strong>）
        </span>
      </div>
    </section>
  );
}
