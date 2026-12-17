import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Unlock, X, Ban } from 'lucide-react';
import { getDayEligibilityMap, getTamsuiDoctor } from '../solver/scheduler';
import type { DayConfig, DoctorConfig, DoctorStats, ScheduleSettings } from '../types';

interface Props {
  dayCfg: DayConfig;
  doctors: DoctorConfig[];
  settings: ScheduleSettings;
  currentDoctorId: string | undefined;
  isLocked: boolean;
  isPreBindMode: boolean;
  stats: DoctorStats[];
  onSelectDoctor: (doctorId: string) => void;
  onToggleLock: () => void;
  onClearPreBind: () => void;
  onClose: () => void;
}

const TYPE_LABEL: Record<string, string> = {
  weekday: '平日',
  saturday: '週六',
  holiday: '假日',
};

export function DayEditPopover({
  dayCfg,
  doctors,
  settings,
  currentDoctorId,
  isLocked,
  isPreBindMode,
  stats,
  onSelectDoctor,
  onToggleLock,
  onClearPreBind,
  onClose,
}: Props) {
  const [allowOverride, setAllowOverride] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const eligMap = getDayEligibilityMap(doctors, settings.year, settings.month, dayCfg.day);
  const statMap = new Map(stats.map((s) => [s.doctorId, s]));
  const dayWeight =
    dayCfg.type === 'weekday'
      ? settings.weights.weekday
      : dayCfg.type === 'saturday'
        ? settings.weights.saturday
        : settings.weights.holiday;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {settings.month}/{dayCfg.day}
              {dayCfg.label ? ` (${dayCfg.label})` : ''} {isPreBindMode ? '預先指定綁定' : '排班調整'}
            </h3>
            <p className="text-xs text-slate-500">
              類別：{TYPE_LABEL[dayCfg.type]}（+{dayWeight} 點）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {isPreBindMode ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50/80 border border-amber-200 px-3 py-2 text-xs">
              <span className="text-amber-900">
                {isLocked
                  ? '此日已預先綁定，產生班表時將固定此人選'
                  : '點選下方醫師即可綁定此日；產生班表時其餘日期自動排'}
              </span>
              {isLocked && (
                <button
                  type="button"
                  onClick={() => {
                    onClearPreBind();
                    onClose();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  解除綁定
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <span className="text-slate-600">
                {isLocked ? '此日已鎖定，換下一組時將保留目前人員' : '鎖定此日可於重排時固定人選'}
              </span>
              <button
                type="button"
                onClick={onToggleLock}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  isLocked
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                }`}
              >
                {isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                {isLocked ? '已鎖定' : '鎖定此日'}
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            {doctors.map((doc) => {
              const elig = eligMap[doc.id];
              const isSelected = doc.id === currentDoctorId;
              const tamsui = getTamsuiDoctor(doctors, doc.id);
              const curWeight = statMap.get(doc.id)?.weightedPoints ?? 0;
              const projWeight = isSelected ? curWeight : curWeight + dayWeight;
              const disabled = !elig.eligibleHard && !allowOverride;

              return (
                <button
                  key={doc.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onSelectDoctor(doc.id);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                    isSelected
                      ? 'border-sky-500 bg-sky-50 ring-1 ring-sky-500'
                      : disabled
                        ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-55'
                        : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-4 w-4 rounded border border-black/15"
                      style={{ backgroundColor: doc.color }}
                    />
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                        <span>{doc.name}</span>
                        <span className="text-[11px] font-normal text-slate-500">
                          (淡水: {tamsui?.name})
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
                        {elig.eligibleHard && elig.softReasons.length === 0 && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> 符合條件
                          </span>
                        )}
                        {elig.softReasons.map((r, i) => (
                          <span
                            key={`s-${i}`}
                            className="inline-flex items-center gap-0.5 text-amber-700"
                          >
                            <AlertTriangle className="h-3 w-3" /> {r}
                          </span>
                        ))}
                        {elig.reasons.map((r, i) => (
                          <span
                            key={`h-${i}`}
                            className="inline-flex items-center gap-0.5 text-red-600 font-medium"
                          >
                            <Ban className="h-3 w-3" /> {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="text-right text-xs">
                    <div className="font-mono text-slate-700">
                      {isSelected ? (
                        <span className="font-bold text-sky-700">
                          {isPreBindMode ? `已綁 ${curWeight} 點` : `${curWeight} 點`}
                        </span>
                      ) : (
                        <span>
                          {isPreBindMode ? '預綁 ' : ''}
                          {curWeight} → <strong>{projWeight}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2 pt-1 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={allowOverride}
              onChange={(e) => setAllowOverride(e.target.checked)}
              className="rounded border-slate-300"
            />
            允許強制覆寫休假/固定星期條件（特殊調班時勾選）
          </label>
        </div>
      </div>
    </div>
  );
}
