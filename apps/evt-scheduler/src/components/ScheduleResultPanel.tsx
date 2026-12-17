import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Pin,
  RefreshCw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { buildCalendarGridLayout } from '../excel/calendarLayout';
import { computeScheduleStats, getTamsuiDoctor, validateAssignment } from '../solver/scheduler';
import { DayEditPopover } from './DayEditPopover';
import type {
  DayConfig,
  DoctorConfig,
  FeasibilityIssue,
  ScheduleSettings,
  ScheduleSolution,
} from '../types';

interface Props {
  doctors: DoctorConfig[];
  days: DayConfig[];
  settings: ScheduleSettings;
  solutions: ScheduleSolution[];
  activeIdx: number;
  lockedAssignments: Record<number, string>;
  diagnostics: FeasibilityIssue[];
  exhaustedMsg: string | null;
  isExporting: boolean;
  onGenerateInitial: () => void;
  onGenerateNext: () => void;
  onSelectHistory: (idx: number) => void;
  onManualChangeDay: (day: number, doctorId: string) => void;
  onQuickBindDay: (day: number, doctorId: string) => void;
  onSetQuickBindDay: (day: number, doctorId: string, bind: boolean) => void;
  onClearLockDay: (day: number) => void;
  onToggleLockDay: (day: number) => void;
  onClearAllLocks: () => void;
  onExportExcel: () => void;
}

const WEEKDAY_COLS = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];

export function ScheduleResultPanel({
  doctors,
  days,
  settings,
  solutions,
  activeIdx,
  lockedAssignments,
  diagnostics,
  exhaustedMsg,
  isExporting,
  onGenerateInitial,
  onGenerateNext,
  onSelectHistory,
  onManualChangeDay,
  onQuickBindDay: _onQuickBindDay,
  onSetQuickBindDay,
  onClearLockDay,
  onToggleLockDay,
  onClearAllLocks,
  onExportExcel,
}: Props) {
  const [editingDay, setEditingDay] = useState<DayConfig | null>(null);
  const [quickBindDocId, setQuickBindDocId] = useState<string | null>(null);
  const quickBindDragRef = useRef<{ docId: string; bind: boolean; lastDay: number } | null>(null);

  useEffect(() => {
    const clearDrag = () => {
      quickBindDragRef.current = null;
    };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);
    return () => {
      window.removeEventListener('pointerup', clearDrag);
      window.removeEventListener('pointercancel', clearDrag);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingDay && quickBindDocId !== null) {
        setQuickBindDocId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingDay, quickBindDocId]);

  const activeSolution = solutions[activeIdx] ?? null;
  const assignments = activeSolution ? activeSolution.assignments : lockedAssignments;
  const lockedCount = Object.keys(lockedAssignments).length;

  const docMap = new Map(doctors.map((d) => [d.id, d]));
  const activeQuickBindDoc = quickBindDocId ? docMap.get(quickBindDocId) ?? null : null;
  const evalResult = activeSolution
    ? computeScheduleStats(doctors, days, settings, assignments)
    : null;
  const preBindStats = !activeSolution
    ? computeScheduleStats(doctors, days, settings, lockedAssignments)
    : null;

  const eligibleByDay = new Map<number, DoctorConfig[]>();
  const zeroEligibleUnlockedDays: number[] = [];
  if (!activeSolution) {
    for (const d of days) {
      const list = doctors.filter(
        (doc) => validateAssignment(doc, settings.year, settings.month, d.day).eligibleHard
      );
      eligibleByDay.set(d.day, list);
      if (list.length === 0 && !lockedAssignments[d.day]) {
        zeroEligibleUnlockedDays.push(d.day);
      }
    }
  }

  const lockedCountByDoc = new Map<string, number>();
  for (const docId of Object.values(lockedAssignments)) {
    lockedCountByDoc.set(docId, (lockedCountByDoc.get(docId) ?? 0) + 1);
  }

  const handleCalendarCellClick = (cfg: DayConfig) => {
    if (activeQuickBindDoc) return;
    setEditingDay(cfg);
  };

  const { grid } = buildCalendarGridLayout(
    settings.year,
    settings.month,
    days,
    settings.compact5WeekLayout
  );

  const minWeighted = evalResult
    ? Math.min(...evalResult.stats.map((s) => s.weightedPoints))
    : 0;
  const maxWeighted = evalResult
    ? Math.max(...evalResult.stats.map((s) => s.weightedPoints))
    : 0;
  const minOffDays = evalResult
    ? Math.min(...evalResult.stats.map((s) => s.saturdayCount + s.holidayCount))
    : 0;
  const maxOffDays = evalResult
    ? Math.max(...evalResult.stats.map((s) => s.saturdayCount + s.holidayCount))
    : 0;

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGenerateInitial}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-sky-700"
          >
            <Sparkles className="h-4 w-4" />
            {activeSolution ? '重新排班' : '產生班表'}
          </button>

          {activeSolution && (
            <button
              type="button"
              onClick={onGenerateNext}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-sm font-bold text-sky-800 hover:bg-sky-100"
            >
              <RefreshCw className="h-4 w-4" />
              換下一組方案
            </button>
          )}

          {solutions.length > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs">
              <button
                type="button"
                disabled={activeIdx <= 0}
                onClick={() => onSelectHistory(activeIdx - 1)}
                className="rounded p-1 text-slate-600 hover:bg-white disabled:opacity-30"
                title="上一組方案"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 font-medium text-slate-700">
                方案 {activeIdx + 1} / {solutions.length}
              </span>
              <button
                type="button"
                disabled={activeIdx >= solutions.length - 1}
                onClick={() => onSelectHistory(activeIdx + 1)}
                className="rounded p-1 text-slate-600 hover:bg-white disabled:opacity-30"
                title="下一組方案"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {lockedCount > 0 && (
            <button
              type="button"
              onClick={onClearAllLocks}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              <Unlock className="h-3.5 w-3.5" />
              解除鎖定 ({lockedCount})
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={!activeSolution || isExporting}
          onClick={onExportExcel}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-4 w-4" />
          {isExporting
            ? '匯出中...'
            : `匯出 EVT班${settings.year}${String(settings.month).padStart(2, '0')}.xlsx`}
        </button>
      </div>

      {/* Diagnostics / Status Banner */}
      {diagnostics.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 shrink-0" />
            無法排出符合全部硬限制的班表：
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            {diagnostics.map((d, i) => (
              <li key={i}>{d.message}</li>
            ))}
          </ul>
        </div>
      )}

      {exhaustedMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          {exhaustedMsg}
        </div>
      )}

      {evalResult && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            evalResult.hardViolations > 0
              ? 'border-red-200 bg-red-50 text-red-800'
              : evalResult.softViolations > 0
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {evalResult.hardViolations > 0 ? (
              <>
                <AlertCircle className="h-4 w-4 text-red-600" />
                <span>
                  目前有 {evalResult.hardViolations} 筆手動覆寫違反硬限制（已在月曆標記警示）
                </span>
              </>
            ) : evalResult.softViolations > 0 ? (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>
                  硬限制全部符合｜有 {evalResult.softViolations} 筆排入軟限制星期
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>全部休假與限制條件符合！點擊任意日期可手動微調或鎖定。</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono font-bold">
            <span>
              加權極差：{evalResult.spread}（{minWeighted} ~ {maxWeighted} 點）
            </span>
            <span>
              假日：{minOffDays} ~ {maxOffDays} 天
              {evalResult.weekendSplits > 0 ? `（拆週末 ${evalResult.weekendSplits} 次）` : '（週末皆連值）'}
            </span>
          </div>
        </div>
      )}

      {!activeSolution && lockedCount > 0 && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            preBindStats && preBindStats.hardViolations > 0
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <Lock className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              已預先綁定 <strong>{lockedCount}</strong> 天（其餘 {Math.max(0, days.length - lockedCount)} 天將在點「產生班表」時依規則自動分配）
              {preBindStats && preBindStats.hardViolations > 0
                ? `｜注意：有 ${preBindStats.hardViolations} 天綁定違反休假/固定星期`
                : ''}
            </span>
          </div>
          <span className="text-[11px] text-slate-600">可繼續點日期調整，或直接按「產生班表」</span>
        </div>
      )}

      {/* Calendar Schedule Preview (mirrors Excel 5-week layout) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm overflow-x-auto">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold text-slate-900">
            {settings.year}-{String(settings.month).padStart(2, '0')}月
          </h2>
          <span className="text-xs text-slate-500">
            {activeQuickBindDoc
              ? `📌 快速綁定模式（${activeQuickBindDoc.name}）：點擊或按住拖曳批次綁定／再點取消（按 Esc 退出）`
              : activeSolution
                ? '點擊任意日期可手動微調或鎖定；點上方醫師可快速批次鎖定'
                : '點擊任意日期可預先指定值班醫師，設定好再點「產生班表」'}
          </span>
        </div>

        {!activeSolution && zeroEligibleUnlockedDays.length > 0 && (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>
              注意：
              <strong>
                {zeroEligibleUnlockedDays.map((d) => `${settings.month}/${d}`).join('、')}
              </strong>{' '}
              目前無人可排（請調整休假或預先指定）
            </span>
          </div>
        )}

        {/* Pre-bind / Quick-lock Brush Bar */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 mr-1">
            <Pin className="h-3.5 w-3.5 text-amber-600" />
            預先綁定：
          </span>
          <button
            type="button"
            onClick={() => setQuickBindDocId(null)}
            className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              !activeQuickBindDoc
                ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            逐格選醫師
          </button>
          {doctors.map((doc) => {
            const selected = activeQuickBindDoc?.id === doc.id;
            const cnt = lockedCountByDoc.get(doc.id) ?? 0;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => setQuickBindDocId(selected ? null : doc.id)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                  selected
                    ? 'border-amber-500 bg-amber-100 text-amber-950 ring-1 ring-amber-400'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
                title={`點選後直接點擊月曆日期即可快速綁定 ${doc.name}`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm border border-black/20"
                  style={{ backgroundColor: doc.color }}
                />
                <span>{doc.name}</span>
                {cnt > 0 && (
                  <span className="rounded bg-amber-200/80 px-1 text-[10px] font-bold text-amber-900">
                    {cnt}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div
          className={`min-w-[640px] border border-slate-400 ${
            activeQuickBindDoc ? 'select-none touch-none' : ''
          }`}
          onPointerMove={(e) => {
            const drag = quickBindDragRef.current;
            if (!drag || !activeQuickBindDoc) return;
            const el = document
              .elementFromPoint(e.clientX, e.clientY)
              ?.closest<HTMLElement>('[data-cal-day]');
            if (!el) return;
            const dayNum = Number(el.dataset.calDay);
            if (!Number.isInteger(dayNum) || dayNum === drag.lastDay) return;
            drag.lastDay = dayNum;
            onSetQuickBindDay(dayNum, drag.docId, drag.bind);
          }}
        >
          {/* Header Row */}
          <div className="grid grid-cols-7 bg-[#FFFF00] text-center text-xs font-bold text-slate-900">
            {WEEKDAY_COLS.map((w) => (
              <div key={w} className="border border-slate-400 py-1.5">
                {w}
              </div>
            ))}
          </div>

          {/* Week Blocks */}
          {grid.map((weekSlots, wIdx) => (
            <div key={wIdx} className="grid grid-cols-7">
              {weekSlots.map((slot, cIdx) => {
                const cfg = slot.dayCfg;
                if (!cfg) {
                  return (
                    <div key={`${wIdx}-${cIdx}`} className="flex flex-col">
                      <div className="h-6 border border-slate-400 bg-[#D9D9D9]" />
                      <div className="flex h-8 items-center justify-center border border-slate-400 bg-white text-xs font-medium text-slate-800">
                        {slot.isLabelSlot ? '台北' : ''}
                      </div>
                      <div className="flex h-7 items-center justify-center border border-slate-400 bg-white text-xs font-medium text-slate-700">
                        {slot.isLabelSlot ? '淡水' : ''}
                      </div>
                    </div>
                  );
                }

                const tpId = assignments[cfg.day];
                const tpDoc = tpId ? docMap.get(tpId) : undefined;
                const tsDoc = tpDoc ? getTamsuiDoctor(doctors, tpDoc.id) : undefined;
                const isLocked = Boolean(lockedAssignments[cfg.day]);
                const elig = tpDoc
                  ? validateAssignment(tpDoc, settings.year, settings.month, cfg.day)
                  : null;
                const hasViolation = elig ? !elig.eligibleHard : false;
                const hasSoft = elig ? elig.softReasons.length > 0 : false;

                const dateColor =
                  cfg.type === 'holiday'
                    ? 'text-red-600 font-bold'
                    : cfg.type === 'saturday'
                      ? 'text-emerald-700 font-medium'
                      : 'text-slate-900';

                const dayEligibleList = !activeSolution ? (eligibleByDay.get(cfg.day) ?? []) : null;
                const eligibleCount = dayEligibleList ? dayEligibleList.length : null;
                const cellBg = tpDoc
                  ? tpDoc.color
                  : eligibleCount === 0
                    ? '#FEF2F2'
                    : eligibleCount === 1
                      ? '#FFFBEB'
                      : '#FFFFFF';
                const eligibleTitle =
                  !tpDoc && dayEligibleList
                    ? eligibleCount === 0
                      ? '全員休假或不在限定範圍'
                      : `可排（${eligibleCount}人）：${dayEligibleList.map((d) => d.name).join('、')}`
                    : undefined;

                return (
                  <div
                    key={`${wIdx}-${cIdx}`}
                    data-cal-day={cfg.day}
                    title={eligibleTitle}
                    onPointerDown={(e) => {
                      if (!activeQuickBindDoc) return;
                      if (e.pointerType === 'mouse' && e.button !== 0) return;
                      e.preventDefault();
                      const bind = lockedAssignments[cfg.day] !== activeQuickBindDoc.id;
                      quickBindDragRef.current = {
                        docId: activeQuickBindDoc.id,
                        bind,
                        lastDay: cfg.day,
                      };
                      onSetQuickBindDay(cfg.day, activeQuickBindDoc.id, bind);
                    }}
                    onPointerEnter={() => {
                      const drag = quickBindDragRef.current;
                      if (!drag || !activeQuickBindDoc || drag.lastDay === cfg.day) return;
                      drag.lastDay = cfg.day;
                      onSetQuickBindDay(cfg.day, drag.docId, drag.bind);
                    }}
                    onClick={() => handleCalendarCellClick(cfg)}
                    className={`group flex flex-col cursor-pointer transition hover:brightness-95 ${
                      isLocked ? 'ring-1 ring-inset ring-amber-400/70' : ''
                    }`}
                  >
                    <div
                      className={`relative flex h-6 items-center justify-center border border-slate-400 bg-[#D9D9D9] text-xs ${dateColor}`}
                    >
                      <span>{cfg.label ? `${cfg.day}(${cfg.label})` : cfg.day}</span>
                      {isLocked && (
                        <Lock
                          className="absolute right-1 top-1 h-3 w-3 text-amber-700"
                          aria-label="已綁定鎖定"
                        />
                      )}
                      {hasViolation && (
                        <AlertCircle
                          className="absolute left-1 top-1 h-3 w-3 text-red-700"
                          aria-label="違反硬限制"
                        />
                      )}
                      {!hasViolation && hasSoft && (
                        <AlertTriangle
                          className="absolute left-1 top-1 h-3 w-3 text-amber-600"
                          aria-label="軟限制"
                        />
                      )}
                    </div>
                    <div
                      className="flex h-8 items-center justify-center border border-slate-400 text-xs font-semibold text-slate-900"
                      style={{ backgroundColor: cellBg }}
                    >
                      {tpDoc ? (
                        tpDoc.name
                      ) : (
                        <>
                          {eligibleCount === 0 && (
                            <span className="text-[10px] font-bold text-red-600 group-hover:hidden">
                              0人可排
                            </span>
                          )}
                          {eligibleCount === 1 && (
                            <span className="text-[10px] font-semibold text-amber-700 group-hover:hidden">
                              僅1人
                            </span>
                          )}
                          {eligibleCount !== null && eligibleCount >= 2 && (
                            <span className="text-[10px] font-normal text-slate-400 group-hover:hidden">
                              可排 {eligibleCount} 人
                            </span>
                          )}
                          <span className="hidden text-[10px] font-normal text-slate-500 group-hover:inline">
                            {activeQuickBindDoc ? `+ ${activeQuickBindDoc.name}` : '+ 指定'}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex h-7 items-center justify-center border border-slate-400 bg-white text-xs text-slate-700">
                      {tsDoc?.name ?? ''}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* Weighted Summary Table */}
      {evalResult && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm overflow-x-auto">
          <h3 className="mb-3 text-sm font-bold text-slate-800">個人班數與加權點數統計（台北主班）</h3>
          <table className="w-full min-w-[540px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-left font-medium">醫師（淡水搭檔）</th>
                <th className="py-2 text-center font-medium">平日×{settings.weights.weekday}</th>
                <th className="py-2 text-center font-medium">週六×{settings.weights.saturday}</th>
                <th className="py-2 text-center font-medium">假日×{settings.weights.holiday}</th>
                <th className="py-2 text-center font-medium">Total</th>
                <th className="py-2 text-center font-medium">加權</th>
                <th className="py-2 text-center font-medium">段數 / 最長連值</th>
                <th className="py-2 text-left pl-3 font-medium">均衡度</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {doctors.map((doc) => {
                const st = evalResult.stats.find((s) => s.doctorId === doc.id);
                const ts = getTamsuiDoctor(doctors, doc.id);
                const w = st?.weightedPoints ?? 0;
                const pct = maxWeighted > 0 ? Math.min(100, (w / maxWeighted) * 100) : 0;

                return (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3.5 w-3.5 rounded border border-black/15"
                          style={{ backgroundColor: doc.color }}
                        />
                        <span className="font-bold text-slate-800">{doc.name}</span>
                        <span className="text-[11px] text-slate-400">({ts?.name})</span>
                      </div>
                    </td>
                    <td className="py-2 text-center font-mono">{st?.weekdayCount ?? 0}</td>
                    <td className="py-2 text-center font-mono">{st?.saturdayCount ?? 0}</td>
                    <td className="py-2 text-center font-mono">{st?.holidayCount ?? 0}</td>
                    <td className="py-2 text-center font-mono font-semibold">
                      {st?.totalDays ?? 0}
                    </td>
                    <td className="py-2 text-center font-mono font-bold text-sky-700">{w}</td>
                    <td className="py-2 text-center text-slate-600">
                      {st?.blocks ?? 0} 段 / {st?.maxRunLength ?? 0} 天
                    </td>
                    <td className="py-2 pl-3 w-36">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: doc.color === '#FFFFFF' ? '#0284c7' : doc.color,
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {editingDay && (
        <DayEditPopover
          dayCfg={editingDay}
          doctors={doctors}
          settings={settings}
          currentDoctorId={assignments[editingDay.day]}
          isLocked={Boolean(lockedAssignments[editingDay.day])}
          isPreBindMode={!activeSolution}
          stats={evalResult?.stats ?? preBindStats?.stats ?? []}
          onSelectDoctor={(docId) => onManualChangeDay(editingDay.day, docId)}
          onToggleLock={() => onToggleLockDay(editingDay.day)}
          onClearPreBind={() => onClearLockDay(editingDay.day)}
          onClose={() => setEditingDay(null)}
        />
      )}
    </div>
  );
}
