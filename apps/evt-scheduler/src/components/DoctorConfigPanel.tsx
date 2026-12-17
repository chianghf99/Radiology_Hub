import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Plus,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { DOCTOR_COLOR_PALETTE } from '../data/defaultDoctors';
import { getIsoWeekday } from '../data/taiwanHolidays';
import {
  formatDaysCompact,
  formatFixedWeekdaysForExcel,
  parseQuickRuleText,
} from '../utils/dateParser';
import type { DayConfig, DoctorConfig, ShiftPreference } from '../types';

interface Props {
  doctors: DoctorConfig[];
  days: DayConfig[];
  year: number;
  month: number;
  reportedDoctorIds: string[];
  onToggleReported: (doctorId: string) => void;
  onChangeDoctors: Dispatch<SetStateAction<DoctorConfig[]>>;
}

const WEEKDAY_LABELS = [
  { wd: 1, label: '一' },
  { wd: 2, label: '二' },
  { wd: 3, label: '三' },
  { wd: 4, label: '四' },
  { wd: 5, label: '五' },
  { wd: 6, label: '六' },
  { wd: 7, label: '日' },
];

const PREF_LABELS: Record<ShiftPreference, string> = {
  inherit: '跟隨全域',
  consecutive: '偏好連續',
  distributed: '偏好分散',
  none: '無偏好',
};

function getDefaultBrushMode(doc: DoctorConfig): 'unavailable' | 'allowed' {
  if (doc.defaultBrushMode) return doc.defaultBrushMode;
  return doc.id === 'doc-3' || doc.name === '黃勇評' ? 'allowed' : 'unavailable';
}

export function DoctorConfigPanel({
  doctors,
  days,
  year,
  month,
  reportedDoctorIds,
  onToggleReported,
  onChangeDoctors,
}: Props) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(doctors[0] ? [doctors[0].id] : [])
  );
  const [brushModeByDoc, setBrushModeByDoc] = useState<Record<string, 'unavailable' | 'allowed'>>(
    {}
  );
  const [quickInputByDoc, setQuickInputByDoc] = useState<Record<string, string>>({});
  const [quickMsgByDoc, setQuickMsgByDoc] = useState<Record<string, string>>({});
  const dragPaintRef = useRef<{
    docId: string;
    mode: 'unavailable' | 'allowed';
    action: 'add' | 'remove';
    lastDay: number;
  } | null>(null);

  useEffect(() => {
    const clearDrag = () => {
      dragPaintRef.current = null;
    };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);
    return () => {
      window.removeEventListener('pointerup', clearDrag);
      window.removeEventListener('pointercancel', clearDrag);
    };
  }, []);

  const reportedSet = new Set(reportedDoctorIds);
  const reportedCount = doctors.filter((d) => reportedSet.has(d.id)).length;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allExpanded = doctors.length > 0 && doctors.every((d) => expandedIds.has(d.id));
  const toggleExpandAll = () => {
    setExpandedIds(allExpanded ? new Set() : new Set(doctors.map((d) => d.id)));
  };

  const firstWd = days.length > 0 ? getIsoWeekday(year, month, 1) : 1;
  const leadingBlanks = firstWd - 1;

  const updateDoc = (id: string, patch: Partial<DoctorConfig>) => {
    onChangeDoctors(doctors.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const moveDoc = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= doctors.length) return;
    const copy = [...doctors];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onChangeDoctors(copy);
  };

  const addDoctor = () => {
    const idx = doctors.length;
    const newId = `doc-${Date.now()}`;
    const newDoc: DoctorConfig = {
      id: newId,
      name: `新醫師${idx + 1}`,
      color: DOCTOR_COLOR_PALETTE[idx % DOCTOR_COLOR_PALETTE.length],
      unavailableDays: [],
      allowedDays: [],
      fixedOffWeekdays: [],
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    };
    onChangeDoctors([...doctors, newDoc]);
    setExpandedIds((prev) => new Set(prev).add(newId));
  };

  const removeDoctor = (id: string) => {
    if (doctors.length <= 2) return;
    onChangeDoctors(doctors.filter((d) => d.id !== id));
    setExpandedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const toggleDate = (doc: DoctorConfig, day: number) => {
    const mode = brushModeByDoc[doc.id] ?? getDefaultBrushMode(doc);
    if (mode === 'unavailable') {
      const exists = doc.unavailableDays.includes(day);
      const next = exists
        ? doc.unavailableDays.filter((x) => x !== day)
        : [...doc.unavailableDays, day].sort((a, b) => a - b);
      updateDoc(doc.id, { unavailableDays: next });
    } else {
      const exists = doc.allowedDays.includes(day);
      const next = exists
        ? doc.allowedDays.filter((x) => x !== day)
        : [...doc.allowedDays, day].sort((a, b) => a - b);
      updateDoc(doc.id, { allowedDays: next });
    }
  };

  const applyDateAction = (
    docId: string,
    day: number,
    mode: 'unavailable' | 'allowed',
    action: 'add' | 'remove'
  ) => {
    onChangeDoctors((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        if (mode === 'unavailable') {
          const exists = d.unavailableDays.includes(day);
          if (action === 'add' && exists) return d;
          if (action === 'remove' && !exists) return d;
          const next =
            action === 'add'
              ? [...d.unavailableDays, day].sort((a, b) => a - b)
              : d.unavailableDays.filter((x) => x !== day);
          return { ...d, unavailableDays: next };
        }
        const exists = d.allowedDays.includes(day);
        if (action === 'add' && exists) return d;
        if (action === 'remove' && !exists) return d;
        const next =
          action === 'add'
            ? [...d.allowedDays, day].sort((a, b) => a - b)
            : d.allowedDays.filter((x) => x !== day);
        return { ...d, allowedDays: next };
      })
    );
  };

  const applyQuickText = (doc: DoctorConfig) => {
    const txt = (quickInputByDoc[doc.id] ?? '').trim();
    if (!txt) return;
    const parsed = parseQuickRuleText(txt, year, month);
    const patch: Partial<DoctorConfig> = {};
    const msgs: string[] = [];

    if (parsed.hasAllowedRule) {
      patch.allowedDays = parsed.allowedDays;
      msgs.push(`限定 ${formatDaysCompact(parsed.allowedDays, month)}`);
    }
    if (parsed.hasUnavailableRule) {
      patch.unavailableDays = parsed.unavailableDays;
      msgs.push(`不排 ${formatDaysCompact(parsed.unavailableDays, month)}`);
    }
    if (parsed.hasFixedWeekdayRule) {
      patch.fixedOffWeekdays = parsed.fixedOffWeekdays;
      msgs.push(formatFixedWeekdaysForExcel(parsed.fixedOffWeekdays));
    }

    if (msgs.length === 0) {
      setQuickMsgByDoc((prev) => ({ ...prev, [doc.id]: '無法辨識日期格式，請用如 10/6-9, 21-25' }));
      return;
    }

    updateDoc(doc.id, patch);
    setQuickMsgByDoc((prev) => ({ ...prev, [doc.id]: `已套用：${msgs.join('；')}` }));
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-bold text-slate-800">醫師名單與個別要求</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              doctors.length > 0 && reportedCount === doctors.length
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            已回報 {reportedCount}/{doctors.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleExpandAll}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            {allExpanded ? (
              <>
                <ChevronsDownUp className="h-3.5 w-3.5" />
                全部收合
              </>
            ) : (
              <>
                <ChevronsUpDown className="h-3.5 w-3.5" />
                全部展開
              </>
            )}
          </button>
          <button
            type="button"
            onClick={addDoctor}
            className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700"
          >
            <Plus className="h-3.5 w-3.5" />
            新增醫師
          </button>
        </div>
      </div>

      <p className="mt-2 text-xs text-slate-500">
        淡水班會依名單順序自動帶「台北的下一順位」，調整順序箭頭即可更改淡水搭檔。
      </p>

      <div className="mt-3 space-y-2">
        {doctors.map((doc, idx) => {
          const isOpen = expandedIds.has(doc.id);
          const nextDoc = doctors[(idx + 1) % doctors.length];
          const brushMode = brushModeByDoc[doc.id] ?? getDefaultBrushMode(doc);

          const summaryBadges: string[] = [];
          if (doc.allowedDays.length > 0) {
            summaryBadges.push(`排 ${formatDaysCompact(doc.allowedDays, month)}`);
          }
          if (doc.unavailableDays.length > 0) {
            summaryBadges.push(`休 ${formatDaysCompact(doc.unavailableDays, month)}`);
          }
          if (doc.fixedOffWeekdays.length > 0) {
            summaryBadges.push(
              `週${doc.fixedOffWeekdays.map((w) => WEEKDAY_LABELS[w - 1]?.label).join('、')}不排${
                doc.fixedOffMode === 'soft' ? '(軟)' : ''
              }`
            );
          }
          if (doc.shiftPreference !== 'inherit') {
            summaryBadges.push(PREF_LABELS[doc.shiftPreference]);
          }

          return (
            <div
              key={doc.id}
              className={`rounded-lg border transition ${
                isOpen ? 'border-sky-300 bg-sky-50/30' : 'border-slate-200 bg-white'
              }`}
            >
              <div
                onClick={() => toggleExpand(doc.id)}
                className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-4 w-4 shrink-0 rounded border border-black/15"
                    style={{ backgroundColor: doc.color }}
                  />
                  <span className="font-bold text-sm text-slate-800 truncate">{doc.name}</span>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                    淡水→{nextDoc?.name}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleReported(doc.id);
                    }}
                    className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                      reportedSet.has(doc.id)
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    }`}
                    title="標記該醫師需求已確認／待確認"
                  >
                    {reportedSet.has(doc.id) && <Check className="h-3 w-3" />}
                    {reportedSet.has(doc.id) ? '已回報' : '待回報'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveDoc(idx, -1);
                    }}
                    disabled={idx === 0}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    title="上移順序"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      moveDoc(idx, 1);
                    }}
                    disabled={idx === doctors.length - 1}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    title="下移順序"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  )}
                </div>
              </div>

              {!isOpen && summaryBadges.length > 0 && (
                <div className="flex flex-wrap gap-1 px-3 pb-2.5">
                  {summaryBadges.map((b, i) => (
                    <span
                      key={i}
                      className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}

              {isOpen && (
                <div className="space-y-3 border-t border-slate-200 bg-white p-3 rounded-b-lg text-xs">
                  {/* Name, color, delete */}
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5">
                      <span className="text-slate-600">姓名</span>
                      <input
                        type="text"
                        value={doc.name}
                        onChange={(e) => updateDoc(doc.id, { name: e.target.value })}
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="text-slate-600">代表色</span>
                      <input
                        type="color"
                        value={doc.color}
                        onChange={(e) => updateDoc(doc.id, { color: e.target.value.toUpperCase() })}
                        className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => removeDoctor(doc.id)}
                      disabled={doctors.length <= 2}
                      className="ml-auto inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      刪除
                    </button>
                  </div>

                  {/* Quick text rule parser */}
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="mb-1 font-medium text-slate-700">
                      快速輸入休假或限定範圍（支援舊表格式）
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={quickInputByDoc[doc.id] ?? ''}
                        onChange={(e) =>
                          setQuickInputByDoc((prev) => ({ ...prev, [doc.id]: e.target.value }))
                        }
                        onKeyDown={(e) => e.key === 'Enter' && applyQuickText(doc)}
                        placeholder="例：10/6-9, 21-25 或 排10/1~10/8 (ex:W3) 或 排前半"
                        className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-sky-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => applyQuickText(doc)}
                        className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 font-medium text-white hover:bg-slate-900"
                      >
                        <Wand2 className="h-3 w-3" />
                        套用
                      </button>
                    </div>
                    {quickMsgByDoc[doc.id] && (
                      <div className="mt-1 text-[11px] text-sky-700">{quickMsgByDoc[doc.id]}</div>
                    )}
                  </div>

                  {/* Interactive calendar brush */}
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex rounded-md border border-slate-200 p-0.5 bg-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            setBrushModeByDoc((prev) => ({ ...prev, [doc.id]: 'unavailable' }))
                          }
                          className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                            brushMode === 'unavailable'
                              ? 'bg-red-600 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          畫筆：不值班日 ({doc.unavailableDays.length})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBrushModeByDoc((prev) => ({ ...prev, [doc.id]: 'allowed' }))
                          }
                          className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                            brushMode === 'allowed'
                              ? 'bg-sky-600 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          畫筆：限定範圍 ({doc.allowedDays.length > 0 ? doc.allowedDays.length : '不限'})
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        {doc.unavailableDays.length > 0 && (
                          <button
                            type="button"
                            onClick={() => updateDoc(doc.id, { unavailableDays: [] })}
                            className="text-[11px] text-red-600 hover:underline"
                          >
                            清除不值班
                          </button>
                        )}
                        {doc.allowedDays.length > 0 && (
                          <button
                            type="button"
                            onClick={() => updateDoc(doc.id, { allowedDays: [] })}
                            className="text-[11px] text-sky-600 hover:underline"
                          >
                            取消限定範圍
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-7 gap-1 text-center select-none touch-none"
                      onPointerMove={(e) => {
                        const drag = dragPaintRef.current;
                        if (!drag || drag.docId !== doc.id) return;
                        const el = document
                          .elementFromPoint(e.clientX, e.clientY)
                          ?.closest<HTMLElement>('[data-paint-day]');
                        if (!el || el.dataset.paintDoc !== doc.id) return;
                        const dayNum = Number(el.dataset.paintDay);
                        if (!Number.isInteger(dayNum) || dayNum === drag.lastDay) return;
                        drag.lastDay = dayNum;
                        applyDateAction(doc.id, dayNum, drag.mode, drag.action);
                      }}
                    >
                      {WEEKDAY_LABELS.map((w) => (
                        <div key={w.wd} className="text-[10px] text-slate-400">
                          {w.label}
                        </div>
                      ))}
                      {Array.from({ length: leadingBlanks }).map((_, i) => (
                        <div key={`b-${i}`} />
                      ))}
                      {days.map((d) => {
                        const isUnavail = doc.unavailableDays.includes(d.day);
                        const hasAllowed = doc.allowedDays.length > 0;
                        const isAllowed = doc.allowedDays.includes(d.day);

                        let cls = 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
                        if (isUnavail) {
                          cls = 'border-red-400 bg-red-100 text-red-700 font-bold line-through';
                        } else if (hasAllowed && isAllowed) {
                          cls = 'border-sky-500 bg-sky-100 text-sky-900 font-bold';
                        } else if (hasAllowed && !isAllowed) {
                          cls = 'border-slate-100 bg-slate-100 text-slate-300';
                        }

                        return (
                          <button
                            key={d.day}
                            type="button"
                            data-paint-doc={doc.id}
                            data-paint-day={d.day}
                            onPointerDown={(e) => {
                              if (e.pointerType === 'mouse' && e.button !== 0) return;
                              e.preventDefault();
                              const curHas =
                                brushMode === 'unavailable'
                                  ? doc.unavailableDays.includes(d.day)
                                  : doc.allowedDays.includes(d.day);
                              const action: 'add' | 'remove' = curHas ? 'remove' : 'add';
                              dragPaintRef.current = {
                                docId: doc.id,
                                mode: brushMode,
                                action,
                                lastDay: d.day,
                              };
                              applyDateAction(doc.id, d.day, brushMode, action);
                            }}
                            onPointerEnter={() => {
                              const drag = dragPaintRef.current;
                              if (!drag || drag.docId !== doc.id || drag.lastDay === d.day) return;
                              drag.lastDay = d.day;
                              applyDateAction(doc.id, d.day, drag.mode, drag.action);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleDate(doc, d.day);
                              }
                            }}
                            className={`rounded border py-1 text-[11px] transition ${cls}`}
                          >
                            {d.day}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400">
                      可點擊或按住拖曳連續選取
                    </p>
                  </div>

                  {/* Fixed weekdays off */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-700">固定不值班星期</span>
                      <select
                        value={doc.fixedOffMode}
                        onChange={(e) =>
                          updateDoc(doc.id, { fixedOffMode: e.target.value as 'hard' | 'soft' })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                      >
                        <option value="hard">嚴格不排（硬限制）</option>
                        <option value="soft">盡量避開（軟限制）</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {WEEKDAY_LABELS.map((w) => {
                        const active = doc.fixedOffWeekdays.includes(w.wd);
                        return (
                          <button
                            key={w.wd}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? doc.fixedOffWeekdays.filter((x) => x !== w.wd)
                                : [...doc.fixedOffWeekdays, w.wd].sort((a, b) => a - b);
                              updateDoc(doc.id, { fixedOffWeekdays: next });
                            }}
                            className={`rounded border py-1 text-center font-medium transition ${
                              active
                                ? 'border-amber-500 bg-amber-100 text-amber-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            週{w.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Personal preference & cap */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">個人班型偏好</span>
                      <select
                        value={doc.shiftPreference}
                        onChange={(e) =>
                          updateDoc(doc.id, { shiftPreference: e.target.value as ShiftPreference })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                      >
                        <option value="inherit">跟隨全域設定</option>
                        <option value="consecutive">偏好連續值班</option>
                        <option value="distributed">偏好分散值班</option>
                        <option value="none">無偏好</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">連值上限覆寫</span>
                      <input
                        type="number"
                        min="1"
                        max="14"
                        value={doc.maxConsecutive ?? ''}
                        placeholder="跟隨全域"
                        onChange={(e) => {
                          const v = e.target.value;
                          updateDoc(doc.id, {
                            maxConsecutive: v === '' ? null : Math.max(1, Number(v)),
                          });
                        }}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </label>
                  </div>

                  {/* Optional Excel note override */}
                  <label className="block">
                    <span className="font-medium text-slate-700">
                      Excel 右側備註文字（選填，留空則自動產生）
                    </span>
                    <input
                      type="text"
                      value={doc.noteOverride ?? ''}
                      onChange={(e) => updateDoc(doc.id, { noteOverride: e.target.value })}
                      placeholder="留空會依上方日期自動格式化"
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
