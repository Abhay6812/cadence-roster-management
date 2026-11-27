import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarRange,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  Assignment,
  Brand,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
  RosterDayStatus,
} from '../types/roster';
import {
  applyBulkShiftUpdate,
  applyBulkSwap,
  BulkShiftOperation,
} from '../engine/scheduler';
import {
  formatShortDate,
  getDayOfWeek,
  getEntryKey,
  getMonthDays,
} from '../utils/dateUtils';

interface BulkShiftSwapModalProps {
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  onApplySwap: (params: {
    empAId: string;
    empBId: string;
    dates: string[];
    swapTempCovers: boolean;
    preserveHardLeaves: boolean;
    note?: string;
  }) => void;
  onApplyBulkShift: (params: {
    employeeIds: string[];
    dates: string[];
    operation: BulkShiftOperation;
  }) => void;
  onClose: () => void;
}

type ToolMode = 'swap' | 'bulk_shift';
type DayFilter = 'all' | 'weekdays' | 'sundays';
type BulkActionKind = 'set_status' | 'shift_days';

const STATUS_OPTIONS: { value: RosterDayStatus; label: string; code: string }[] = [
  { value: 'WORK', label: 'Working (W)', code: 'W' },
  { value: 'WEEKLY_OFF', label: 'Weekly Off (WO)', code: 'WO' },
  { value: 'PUBLIC_HOLIDAY', label: 'Public Holiday (PH)', code: 'PH' },
  { value: 'PLANNED_LEAVE', label: 'Planned Leave (LV)', code: 'LV' },
  { value: 'COMP_OFF', label: 'Comp-Off (CO)', code: 'CO' },
  { value: 'UNAVAILABLE', label: 'Unavailable (UA)', code: 'UA' },
];

export const BulkShiftSwapModal: React.FC<BulkShiftSwapModalProps> = ({
  roster,
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  onApplySwap,
  onApplyBulkShift,
  onClose,
}) => {
  const monthDays = useMemo(() => getMonthDays(roster.month), [roster.month]);
  const podsById = useMemo(() => new Map(pods.map((p) => [p.id, p])), [pods]);
  const employeesById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const [mode, setMode] = useState<ToolMode>('swap');

  // Shared date range
  const [startDate, setStartDate] = useState<string>(monthDays[0] ?? '');
  const [endDate, setEndDate] = useState<string>(
    monthDays[Math.min(6, monthDays.length - 1)] ?? monthDays[0] ?? ''
  );
  const [dayFilter, setDayFilter] = useState<DayFilter>('all');
  const [preserveHardLeaves, setPreserveHardLeaves] = useState<boolean>(true);
  const [note, setNote] = useState<string>('');

  // Swap state
  const [empAId, setEmpAId] = useState<string>(employees[0]?.id ?? '');
  const [empBId, setEmpBId] = useState<string>(employees[1]?.id ?? employees[0]?.id ?? '');
  const [swapTempCovers, setSwapTempCovers] = useState<boolean>(false);

  // Bulk shift state
  const [selectedPodFilter, setSelectedPodFilter] = useState<string>(pods[0]?.id ?? 'ALL');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>(() =>
    employees.filter((e) => e.podId === (pods[0]?.id ?? '')).map((e) => e.id)
  );
  const [bulkActionKind, setBulkActionKind] = useState<BulkActionKind>('shift_days');
  const [targetStatus, setTargetStatus] = useState<RosterDayStatus>('WEEKLY_OFF');
  const [shiftOffset, setShiftOffset] = useState<number>(1);

  const selectedDates = useMemo(() => {
    const start = startDate <= endDate ? startDate : endDate;
    const end = endDate >= startDate ? endDate : startDate;
    return monthDays.filter((d) => {
      if (d < start || d > end) return false;
      const dow = getDayOfWeek(d);
      if (dayFilter === 'sundays') return dow === 0;
      if (dayFilter === 'weekdays') return dow >= 1 && dow <= 5;
      return true;
    });
  }, [monthDays, startDate, endDate, dayFilter]);

  const visiblePickerEmployees = useMemo(() => {
    if (selectedPodFilter === 'ALL') return employees;
    return employees.filter((e) => e.podId === selectedPodFilter);
  }, [employees, selectedPodFilter]);

  const toggleEmployee = (id: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const applyQuickRange = (kind: 'single' | 'week' | 'month') => {
    if (monthDays.length === 0) return;
    if (kind === 'single') {
      const anchor = startDate || monthDays[0];
      setStartDate(anchor);
      setEndDate(anchor);
    } else if (kind === 'week') {
      const idx = Math.max(0, monthDays.indexOf(startDate));
      const endIdx = Math.min(monthDays.length - 1, idx + 6);
      setStartDate(monthDays[idx]);
      setEndDate(monthDays[endIdx]);
    } else {
      setStartDate(monthDays[0]);
      setEndDate(monthDays[monthDays.length - 1]);
    }
  };

  const bulkOperation: BulkShiftOperation = useMemo(() => {
    if (bulkActionKind === 'set_status') {
      return {
        kind: 'set_status',
        status: targetStatus,
        note: note.trim() || undefined,
        preserveHardLeaves,
      };
    }
    return {
      kind: 'shift_days',
      offsetDays: shiftOffset,
      note: note.trim() || undefined,
      preserveHardLeaves,
    };
  }, [bulkActionKind, targetStatus, shiftOffset, note, preserveHardLeaves]);

  // Live simulation preview
  const simulation = useMemo(() => {
    const ctx = { pods, processes, brands, employees, assignments, holidays };
    if (mode === 'swap') {
      const { updatedRoster, swappedCount } = applyBulkSwap(
        roster,
        empAId,
        empBId,
        selectedDates,
        {
          swapTempCovers,
          preserveHardLeaves,
          note: note.trim() || undefined,
        },
        ctx
      );
      return {
        updatedRoster,
        affectedCount: swappedCount,
      };
    }
    const { updatedRoster, modifiedCells } = applyBulkShiftUpdate(
      roster,
      selectedEmployeeIds,
      selectedDates,
      bulkOperation,
      ctx
    );
    return {
      updatedRoster,
      affectedCount: modifiedCells,
    };
  }, [
    mode,
    roster,
    pods,
    processes,
    brands,
    employees,
    assignments,
    holidays,
    empAId,
    empBId,
    selectedDates,
    swapTempCovers,
    preserveHardLeaves,
    note,
    selectedEmployeeIds,
    bulkOperation,
  ]);

  const covBefore = roster.summary.coverageRate;
  const covAfter = simulation.updatedRoster.summary.coverageRate;
  const covDelta = Math.round((covAfter - covBefore) * 10) / 10;

  const critBefore = roster.summary.criticalConflicts;
  const critAfter = simulation.updatedRoster.summary.criticalConflicts;
  const critDelta = critAfter - critBefore;

  const passBefore = roster.summary.hardConstraintPassRate;
  const passAfter = simulation.updatedRoster.summary.hardConstraintPassRate;
  const passDelta = Math.round((passAfter - passBefore) * 10) / 10;

  const empA = employeesById.get(empAId);
  const empB = employeesById.get(empBId);

  const canApply =
    mode === 'swap'
      ? Boolean(empAId && empBId && empAId !== empBId && simulation.affectedCount > 0)
      : selectedEmployeeIds.length > 0 && simulation.affectedCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-zinc-950">
              Bulk Shift & Employee Swap
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Swap schedules between two employees or shift a team-wide date range with live SLA preview.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5 text-xs">
          {/* Mode Switcher */}
          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => setMode('swap')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'swap'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Swap Between Employees
            </button>
            <button
              type="button"
              onClick={() => setMode('bulk_shift')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'bulk_shift'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              Bulk Shift / Status
            </button>
          </div>

          {/* Date Range Controls */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-zinc-800">
                Date Scope ({selectedDates.length} day{selectedDates.length === 1 ? '' : 's'})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickRange('single')}
                  className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Single Day
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickRange('week')}
                  className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  7 Days
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickRange('month')}
                  className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Full Month
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600">
                  From Date
                </label>
                <select
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                >
                  {monthDays.map((d) => (
                    <option key={d} value={d}>
                      {formatShortDate(d)} ({d})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600">
                  To Date
                </label>
                <select
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                >
                  {monthDays.map((d) => (
                    <option key={d} value={d}>
                      {formatShortDate(d)} ({d})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600">
                  Day Filter
                </label>
                <select
                  value={dayFilter}
                  onChange={(e) => setDayFilter(e.target.value as DayFilter)}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="all">All days in range</option>
                  <option value="weekdays">Weekdays only (Mon–Fri)</option>
                  <option value="sundays">Sundays only</option>
                </select>
              </div>
            </div>
          </div>

          {mode === 'swap' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-11">
                <div className="sm:col-span-5">
                  <label className="block font-medium text-zinc-700">
                    Employee A
                  </label>
                  <select
                    value={empAId}
                    onChange={(e) => setEmpAId(e.target.value)}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({podsById.get(e.podId)?.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-center sm:col-span-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEmpAId(empBId);
                      setEmpBId(empAId);
                    }}
                    title="Flip employees"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="sm:col-span-5">
                  <label className="block font-medium text-zinc-700">
                    Employee B
                  </label>
                  <select
                    value={empBId}
                    onChange={(e) => setEmpBId(e.target.value)}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({podsById.get(e.podId)?.name})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {empAId === empBId && (
                <div className="text-xs text-red-600">
                  Select two different employees to swap schedules.
                </div>
              )}

              {/* Day-by-day swap diff preview (first 7 days) */}
              {empA && empB && empAId !== empBId && selectedDates.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-zinc-200">
                  <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 text-[11px] font-medium text-zinc-600">
                    <span>Schedule Exchange Preview</span>
                    <span className="font-mono tabular-nums">
                      {simulation.affectedCount} of {selectedDates.length} day(s) eligible
                    </span>
                  </div>
                  <div className="max-h-36 divide-y divide-zinc-100 overflow-y-auto">
                    {selectedDates.slice(0, 10).map((d) => {
                      const stA =
                        roster.entries[getEntryKey(empA.id, d)]?.status ?? 'WORK';
                      const stB =
                        roster.entries[getEntryKey(empB.id, d)]?.status ?? 'WORK';
                      return (
                        <div
                          key={d}
                          className="flex items-center justify-between px-3.5 py-1.5 font-mono text-[11px] tabular-nums"
                        >
                          <span className="text-zinc-600">{formatShortDate(d)}</span>
                          <span className="text-zinc-900">
                            {empA.name.split(' ')[0]}: {stA} → {stB}
                          </span>
                          <span className="text-zinc-900">
                            {empB.name.split(' ')[0]}: {stB} → {stA}
                          </span>
                        </div>
                      );
                    })}
                    {selectedDates.length > 10 && (
                      <div className="px-3.5 py-1.5 text-center text-[11px] text-zinc-500">
                        + {selectedDates.length - 10} more day(s)
                      </div>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700">
                <input
                  type="checkbox"
                  checked={swapTempCovers}
                  onChange={(e) => setSwapTempCovers(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-950"
                />
                Also swap temporary brand backup covers between employees
              </label>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Target Employees Picker */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-zinc-700">
                    Target Employees ({selectedEmployeeIds.length} selected)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={selectedPodFilter}
                      onChange={(e) => setSelectedPodFilter(e.target.value)}
                      className="h-7 rounded border border-zinc-200 bg-white px-2 text-[11px] text-zinc-800"
                    >
                      <option value="ALL">All Pods</option>
                      {pods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEmployeeIds((prev) =>
                          Array.from(
                            new Set([
                              ...prev,
                              ...visiblePickerEmployees.map((e) => e.id),
                            ])
                          )
                        )
                      }
                      className="rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Select Visible
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedEmployeeIds([])}
                      className="rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="mt-2 grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-zinc-200 p-2.5 sm:grid-cols-3">
                  {visiblePickerEmployees.map((emp) => {
                    const checked = selectedEmployeeIds.includes(emp.id);
                    return (
                      <label
                        key={emp.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                          checked
                            ? 'border-blue-600 bg-blue-50/70 text-blue-900 font-medium'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEmployee(emp.id)}
                          className="h-3.5 w-3.5 rounded border-zinc-300 accent-blue-600"
                        />
                        <span className="truncate">{emp.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Bulk Operation Selector */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-zinc-700">
                    Bulk Operation
                  </label>
                  <select
                    value={bulkActionKind}
                    onChange={(e) =>
                      setBulkActionKind(e.target.value as BulkActionKind)
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="shift_days">
                      Shift Schedule Pattern (± Days)
                    </option>
                    <option value="set_status">Set Uniform Day Status</option>
                  </select>
                </div>

                {bulkActionKind === 'shift_days' ? (
                  <div>
                    <label className="block font-medium text-zinc-700">
                      Day Offset
                    </label>
                    <select
                      value={shiftOffset}
                      onChange={(e) => setShiftOffset(Number(e.target.value))}
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                    >
                      <option value={-3}>-3 days (earlier)</option>
                      <option value={-2}>-2 days (earlier)</option>
                      <option value={-1}>-1 day (earlier)</option>
                      <option value={1}>+1 day (later)</option>
                      <option value={2}>+2 days (later)</option>
                      <option value={3}>+3 days (later)</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block font-medium text-zinc-700">
                      Target Status
                    </label>
                    <select
                      value={targetStatus}
                      onChange={(e) =>
                        setTargetStatus(e.target.value as RosterDayStatus)
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Shared Options & Note */}
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={preserveHardLeaves}
                onChange={(e) => setPreserveHardLeaves(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-300 accent-zinc-950"
              />
              Preserve approved planned leaves, comp-offs, and marked unavailability
            </label>

            <div>
              <label className="block font-medium text-zinc-700">
                Audit / Manager Note (optional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  mode === 'swap'
                    ? 'e.g., Holiday rotation swap between Pod Alpha specialists'
                    : 'e.g., Rotated Pod Beta weekly off window by +1 day'
                }
                className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Accuracy & Conflict Impact Preview */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium text-zinc-900">
                {critDelta > 0 ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                    <span className="text-red-700">
                      Introduces +{critDelta} critical conflict(s)
                    </span>
                  </>
                ) : critDelta < 0 ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span className="text-emerald-700">
                      Resolves {Math.abs(critDelta)} critical conflict(s)
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Zero net change in critical conflicts</span>
                  </>
                )}
              </div>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {simulation.affectedCount}{' '}
                {mode === 'swap' ? 'day pair(s)' : 'cell(s)'} updated
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-zinc-200/80 pt-2.5 font-mono text-[11px] tabular-nums">
              <div>
                <span className="text-zinc-500">Coverage: </span>
                <span className="font-semibold text-zinc-900">
                  {covAfter.toFixed(1)}%
                </span>{' '}
                <span
                  className={
                    covDelta > 0
                      ? 'text-emerald-700'
                      : covDelta < 0
                      ? 'text-red-700'
                      : 'text-zinc-400'
                  }
                >
                  ({covDelta > 0 ? `+${covDelta.toFixed(1)}` : covDelta.toFixed(1)}%)
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Constraint Pass: </span>
                <span className="font-semibold text-zinc-900">
                  {passAfter.toFixed(1)}%
                </span>{' '}
                <span
                  className={
                    passDelta > 0
                      ? 'text-emerald-700'
                      : passDelta < 0
                      ? 'text-red-700'
                      : 'text-zinc-400'
                  }
                >
                  ({passDelta > 0 ? `+${passDelta.toFixed(1)}` : passDelta.toFixed(1)}%)
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Critical: </span>
                <span className="font-semibold text-zinc-900">{critAfter}</span>{' '}
                <span
                  className={
                    critDelta < 0
                      ? 'text-emerald-700'
                      : critDelta > 0
                      ? 'text-red-700'
                      : 'text-zinc-400'
                  }
                >
                  ({critDelta > 0 ? `+${critDelta}` : critDelta})
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4">
          <span className="text-xs text-zinc-500">
            Updated cells are locked and recorded in the Audit Trail
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={() => {
                if (mode === 'swap') {
                  onApplySwap({
                    empAId,
                    empBId,
                    dates: selectedDates,
                    swapTempCovers,
                    preserveHardLeaves,
                    note: note.trim() || undefined,
                  });
                } else {
                  onApplyBulkShift({
                    employeeIds: selectedEmployeeIds,
                    dates: selectedDates,
                    operation: bulkOperation,
                  });
                }
                onClose();
              }}
              className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {mode === 'swap' ? 'Apply Swap' : 'Apply Bulk Shift'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
