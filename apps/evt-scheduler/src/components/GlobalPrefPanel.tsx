import { Layers } from 'lucide-react';
import type { GlobalPreference, ScheduleSettings } from '../types';

interface Props {
  settings: ScheduleSettings;
  onUpdateSettings: (patch: Partial<ScheduleSettings>) => void;
}

const PREF_OPTIONS: { value: GlobalPreference; label: string; desc: string }[] = [
  { value: 'consecutive', label: '偏好連續值班', desc: '盡量連排數日成一段' },
  { value: 'distributed', label: '偏好分散值班', desc: '盡量隔天、不連排' },
  { value: 'none', label: '無特別偏好', desc: '僅依點數與條件平均' },
];

export function GlobalPrefPanel({ settings, onUpdateSettings }: Props) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
        <Layers className="h-4 w-4 text-sky-600" />
        <h2 className="text-sm font-bold text-slate-800">全域排班偏好</h2>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {PREF_OPTIONS.map((opt) => {
          const active = settings.globalPreference === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onUpdateSettings({ globalPreference: opt.value })}
              className={`rounded-lg border px-2.5 py-2 text-left transition ${
                active
                  ? 'border-sky-500 bg-sky-50 text-sky-900 ring-1 ring-sky-500'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-bold">{opt.label}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</div>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
        <div>
          <span className="font-medium text-slate-700">連續值班天數上限</span>
          <span className="ml-1.5 text-slate-500">（個別醫師可於下方覆寫）</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                globalMaxConsecutive: Math.max(1, settings.globalMaxConsecutive - 1),
              })
            }
            className="h-6 w-6 rounded border border-slate-300 bg-white font-bold hover:bg-slate-100"
          >
            -
          </button>
          <span className="w-8 text-center font-bold text-slate-800">
            {settings.globalMaxConsecutive} 天
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                globalMaxConsecutive: Math.min(14, settings.globalMaxConsecutive + 1),
              })
            }
            className="h-6 w-6 rounded border border-slate-300 bg-white font-bold hover:bg-slate-100"
          >
            +
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs">
        <div>
          <div className="font-medium text-slate-700">假日盡量平均（整包週末優先）</div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            壓低各醫師六日／國定落差，並盡量維持完整週末連值不拆班
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.balanceHolidays}
          onClick={() => onUpdateSettings({ balanceHolidays: !settings.balanceHolidays })}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
            settings.balanceHolidays ? 'bg-sky-600' : 'bg-slate-300'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
              settings.balanceHolidays ? 'translate-x-[18px]' : 'translate-x-[3px]'
            }`}
          />
        </button>
      </div>
    </section>
  );
}
