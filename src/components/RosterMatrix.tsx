import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ChevronDown,
  Search,
  Check,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  Assignment,
  Brand,
  CoveringAllocation,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessCoverageCell,
  ProcessDefinition,
  PublicHoliday,
  RosterConflict,
  RosterDayStatus,
  RosterViewMode,
} from '../types/roster';
import {
  CALENDAR_RULE_SHORT,
  DAY_NAMES_SHORT,
  formatShortDate,
  getDayNumber,
  getDayOfWeek,
  getEntryKey,
  getMonthDays,
} from '../utils/dateUtils';
import {
  AutoOptimizeProposal,
  BulkShiftOperation,
  evaluateCoverageGrid,
} from '../engine/scheduler';
import { CellEditModal } from './CellEditModal';
import { BulkShiftSwapModal } from './BulkShiftSwapModal';
import { AutoOptimizeModal } from './AutoOptimizeModal';

interface RosterMatrixProps {
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  viewMode: RosterViewMode;
  onViewModeChange: (mode: RosterViewMode) => void;
  onSaveCell: (
    employeeId: string,
    date: string,
    status: RosterDayStatus,
    note: string | undefined,
    tempCovers: CoveringAllocation[] | undefined
  ) => void;
  onAssignBackup: (
    backupEmployeeId: string,
    date: string,
    brandId: string,
    processId: string
  ) => void;
  onApplyBulkSwap: (params: {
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
  onApplyOptimization: (proposal: AutoOptimizeProposal) => void;
  selectedEmployeeId?: string;
  onSelectEmployeeId?: (employeeId: string) => void;
}

const VIEW_TABS: { id: RosterViewMode; label: string }[] = [
  { id: 'company', label: 'Company-Wide' },
  { id: 'pod', label: 'Pod-Wise' },
  { id: 'brand', label: 'Brand-Wise' },
  { id: 'process', label: 'Process-Wise' },
  { id: 'employee', label: 'Employee-Wise' },
];

function getCellStyle(status: RosterDayStatus, hasTempCover: boolean, hasConflict: boolean) {
  if (hasConflict) {
    return 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-300 font-semibold';
  }
  switch (status) {
    case 'WORK':
      return hasTempCover
        ? 'bg-blue-50 text-blue-700 font-semibold'
        : 'bg-emerald-50/70 text-emerald-800';
    case 'WEEKLY_OFF':
      return 'bg-zinc-100 text-zinc-500';
    case 'PUBLIC_HOLIDAY':
      return 'bg-sky-50 text-sky-700';
    case 'PLANNED_LEAVE':
    case 'COMP_OFF':
    case 'UNAVAILABLE':
      return 'bg-amber-50 text-amber-800 font-medium';
    default:
      return 'bg-white text-zinc-600';
  }
}

function getStatusCode(status: RosterDayStatus): string {
  switch (status) {
    case 'WORK':
      return 'W';
    case 'WEEKLY_OFF':
      return 'WO';
    case 'PUBLIC_HOLIDAY':
      return 'PH';
    case 'PLANNED_LEAVE':
      return 'LV';
    case 'COMP_OFF':
      return 'CO';
    case 'UNAVAILABLE':
      return 'UA';
  }
}

export const RosterMatrix: React.FC<RosterMatrixProps> = ({
  roster,
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  viewMode,
  onViewModeChange,
  onSaveCell,
  onAssignBackup,
  onApplyBulkSwap,
  onApplyBulkShift,
  onApplyOptimization,
  selectedEmployeeId: controlledEmployeeId,
  onSelectEmployeeId,
}) => {
  const [search, setSearch] = useState('');
  const [selectedPodId, setSelectedPodId] = useState<string>(pods[0]?.id ?? '');
  const [selectedProcessId, setSelectedProcessId] = useState<string>('ALL');
  const [internalEmployeeId, setInternalEmployeeId] = useState<string>(
    employees[0]?.id ?? ''
  );
  const activeEmployeeId = controlledEmployeeId ?? internalEmployeeId;
  const setActiveEmployeeId = (empId: string) => {
    setInternalEmployeeId(empId);
    onSelectEmployeeId?.(empId);
  };
  const [brandStructureFilter, setBrandStructureFilter] = useState<
    'all' | 'single' | 'multi'
  >('all');
  const [editingCell, setEditingCell] = useState<{
    employee: Employee;
    date: string;
  } | null>(null);
  const [inspectBrandCell, setInspectBrandCell] = useState<ProcessCoverageCell | null>(
    null
  );
  const [showBulkModal, setShowBulkModal] = useState<boolean>(false);
  const [showAutoOptimizeModal, setShowAutoOptimizeModal] = useState<boolean>(false);

  const days = useMemo(() => getMonthDays(roster.month), [roster.month]);
  const holidaysByDate = useMemo(
    () => new Map(holidays.map((h) => [h.date, h])),
    [holidays]
  );
  const employeesById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );
  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const podsById = useMemo(() => new Map(pods.map((p) => [p.id, p])), [pods]);

  const coverageGrid = useMemo(
    () =>
      evaluateCoverageGrid(roster.month, roster.entries, {
        pods,
        processes,
        brands,
        employees,
        assignments,
        holidays,
      }),
    [roster.month, roster.entries, pods, processes, brands, employees, assignments, holidays]
  );

  // Conflicts indexed by employee::date and date
  const employeeConflictKeys = useMemo(() => {
    const set = new Set<string>();
    for (const c of roster.conflicts) {
      if (c.severity === 'critical' && c.employeeId) {
        set.add(`${c.employeeId}::${c.date}`);
      }
    }
    return set;
  }, [roster.conflicts]);

  const dailyCriticalCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of roster.conflicts) {
      if (c.severity === 'critical') {
        map.set(c.date, (map.get(c.date) ?? 0) + 1);
      }
    }
    return map;
  }, [roster.conflicts]);

  const openSlotConflictCount = useMemo(
    () =>
      roster.conflicts.filter(
        (c) =>
          c.type === 'NO_COVERAGE' ||
          c.type === 'UNDERSTAFFED' ||
          c.type === 'LEAVE_CONFLICT'
      ).length,
    [roster.conflicts]
  );

  const brandAssigneeCount = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const a of assignments) {
      if (!map.has(a.brandId)) map.set(a.brandId, new Set());
      map.get(a.brandId)!.add(a.employeeId);
    }
    return map;
  }, [assignments]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (viewMode === 'pod' && selectedPodId && e.podId !== selectedPodId) {
        return false;
      }
      if (!q) return true;
      const podName = podsById.get(e.podId)?.name.toLowerCase() ?? '';
      const empBrands = assignments
        .filter((a) => a.employeeId === e.id)
        .map((a) => brandsById.get(a.brandId)?.name.toLowerCase() ?? '')
        .join(' ');
      return (
        e.name.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q) ||
        podName.includes(q) ||
        empBrands.includes(q)
      );
    });
  }, [employees, viewMode, selectedPodId, search, podsById, assignments, brandsById]);

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return brands.filter((b) => {
      const count = brandAssigneeCount.get(b.id)?.size ?? 0;
      if (brandStructureFilter === 'single' && count > 1) return false;
      if (brandStructureFilter === 'multi' && count <= 1) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        (podsById.get(b.podId)?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [brands, brandStructureFilter, brandAssigneeCount, search, podsById]);

  // Conflicts matching inspected brand cell
  const inspectCellConflict: RosterConflict | undefined = useMemo(() => {
    if (!inspectBrandCell) return undefined;
    return roster.conflicts.find(
      (c) =>
        c.date === inspectBrandCell.date &&
        c.brandId === inspectBrandCell.brandId &&
        c.processId === inspectBrandCell.processId
    );
  }, [inspectBrandCell, roster.conflicts]);

  const renderEmployeeRow = (emp: Employee) => {
    const empAssignments = assignments.filter((a) => a.employeeId === emp.id);
    const brandSummary =
      empAssignments.length > 0
        ? empAssignments
            .map((a) => brandsById.get(a.brandId)?.name ?? a.brandId)
            .join(', ')
        : 'Pod Float / Escalation';

    let workDays = 0;
    let offDays = 0;
    for (const d of days) {
      const st = roster.entries[getEntryKey(emp.id, d)]?.status;
      if (st === 'WORK') workDays += 1;
      else if (st === 'WEEKLY_OFF' || st === 'PUBLIC_HOLIDAY') offDays += 1;
    }

    return (
      <tr key={emp.id} className="group border-b border-zinc-100 hover:bg-zinc-50/80">
        <td className="sticky left-0 z-10 w-60 min-w-60 border-r border-zinc-200 bg-white px-4 py-2 group-hover:bg-zinc-50">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveEmployeeId(emp.id);
                onViewModeChange('employee');
              }}
              className="truncate text-left text-xs font-medium text-zinc-900 hover:text-blue-600"
            >
              {emp.name}
            </button>
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums shrink-0">
              {workDays}w/{offDays}o
            </span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-zinc-500">
            {emp.role === 'Pod Lead' ? 'Lead · ' : ''}
            {brandSummary}
          </div>
        </td>
        {days.map((date) => {
          const entry = roster.entries[getEntryKey(emp.id, date)];
          const status = entry?.status ?? 'WORK';
          const hasTempCover = (entry?.tempCovers?.length ?? 0) > 0;
          const hasConflict = employeeConflictKeys.has(`${emp.id}::${date}`);
          const code = getStatusCode(status);

          return (
            <td key={date} className="p-0.5 text-center">
              <button
                type="button"
                onClick={() => setEditingCell({ employee: emp, date })}
                title={`${emp.name} · ${formatShortDate(date)} · ${status}${
                  hasTempCover ? ' (Includes temporary cover)' : ''
                }`}
                className={`flex h-8 w-9 items-center justify-center rounded text-[11px] font-mono tabular-nums transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-blue-600 ${getCellStyle(
                  status,
                  hasTempCover,
                  hasConflict
                )}`}
              >
                {code}
                {hasTempCover ? '+' : ''}
              </button>
            </td>
          );
        })}
      </tr>
    );
  };

  const renderDayHeaders = () => (
    <thead className="sticky top-0 z-20 bg-zinc-50">
      <tr className="border-b border-zinc-200">
        <th className="sticky left-0 z-30 w-60 min-w-60 border-r border-zinc-200 bg-zinc-50 px-4 py-2.5 text-left text-xs font-medium text-zinc-600">
          {viewMode === 'brand'
            ? 'Brand / Process'
            : viewMode === 'process'
            ? 'Process / Brand'
            : 'Employee / Assignment'}
        </th>
        {days.map((date) => {
          const dow = getDayOfWeek(date);
          const isSun = dow === 0;
          const holiday = holidaysByDate.get(date);
          const critCount = dailyCriticalCounts.get(date) ?? 0;

          return (
            <th
              key={date}
              title={holiday ? `${formatShortDate(date)} — ${holiday.name}` : formatShortDate(date)}
              className={`min-w-10 px-0.5 py-2 text-center font-normal ${
                holiday
                  ? 'bg-sky-50/80'
                  : isSun
                  ? 'bg-zinc-100/70'
                  : 'bg-zinc-50'
              }`}
            >
              <div className="text-[10px] text-zinc-500">
                {DAY_NAMES_SHORT[dow].slice(0, 2)}
              </div>
              <div
                className={`font-mono text-xs font-medium tabular-nums ${
                  critCount > 0
                    ? 'text-red-700'
                    : holiday
                    ? 'text-sky-700'
                    : 'text-zinc-900'
                }`}
              >
                {getDayNumber(date)}
              </div>
              <div className="mt-0.5 h-3 font-mono text-[9px] tabular-nums">
                {critCount > 0 ? (
                  <span className="text-red-600 font-semibold">{critCount}!</span>
                ) : holiday ? (
                  <span className="text-sky-600">PH</span>
                ) : null}
              </div>
            </th>
          );
        })}
      </tr>
    </thead>
  );

  // Employee-wise deep-dive calendar view
  const renderEmployeeView = () => {
    const emp = employeesById.get(activeEmployeeId) ?? employees[0];
    if (!emp) return null;

    const pod = podsById.get(emp.podId);
    const empAsgs = assignments.filter((a) => a.employeeId === emp.id);

    let workCount = 0;
    let woCount = 0;
    let phCount = 0;
    let leaveCount = 0;
    let currentStreak = 0;
    let maxStreak = 0;

    for (const d of days) {
      const st = roster.entries[getEntryKey(emp.id, d)]?.status ?? 'WORK';
      if (st === 'WORK') {
        workCount += 1;
        currentStreak += 1;
        if (currentStreak > maxStreak) maxStreak = currentStreak;
      } else {
        currentStreak = 0;
        if (st === 'WEEKLY_OFF') woCount += 1;
        else if (st === 'PUBLIC_HOLIDAY') phCount += 1;
        else leaveCount += 1;
      }
    }

    const totalRestDays = days.length - workCount;
    const isBurnoutRisk =
      maxStreak >= 7 || (days.length >= 28 && totalRestDays < 4);

    const firstDow = getDayOfWeek(days[0]); // 0=Sun..6=Sat
    const leadingBlanks = Array.from({ length: firstDow }, (_, i) => i);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500">
                Select Employee
              </label>
              <div className="relative mt-1">
                <select
                  value={emp.id}
                  onChange={(e) => setActiveEmployeeId(e.target.value)}
                  className="h-9 appearance-none rounded-lg border border-zinc-200 bg-white pl-3 pr-8 text-sm font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({podsById.get(e.podId)?.name})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-zinc-400" />
              </div>
            </div>
            <div className="h-8 w-px bg-zinc-200 hidden sm:block" />
            <div className="text-xs text-zinc-600">
              <div className="font-medium text-zinc-900">
                {emp.role} · {pod?.name}
              </div>
              <div className="mt-0.5 text-zinc-500">
                Weekly Off:{' '}
                {emp.weeklyOffRule === 'fixed' && emp.fixedOffDay !== undefined
                  ? `Fixed ${DAY_NAMES_SHORT[emp.fixedOffDay]}`
                  : `Rotational${
                      emp.preferredOffDay !== undefined
                        ? ` (prefers ${DAY_NAMES_SHORT[emp.preferredOffDay]})`
                        : ''
                    }`}{' '}
                · Skills: {emp.skills.join(', ')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6 font-mono text-xs tabular-nums">
            <div>
              <span className="text-zinc-500">Work</span>{' '}
              <span className="font-semibold text-zinc-950">{workCount}d</span>
            </div>
            <div>
              <span className="text-zinc-500">Weekly Off</span>{' '}
              <span className="font-semibold text-zinc-950">{woCount}d</span>
            </div>
            <div>
              <span className="text-zinc-500">Holidays</span>{' '}
              <span className="font-semibold text-zinc-950">{phCount}d</span>
            </div>
            <div>
              <span className="text-zinc-500">Leaves</span>{' '}
              <span className="font-semibold text-zinc-950">{leaveCount}d</span>
            </div>
            <div>
              <span className="text-zinc-500">Rest</span>{' '}
              <span
                className={`font-semibold ${
                  days.length >= 28 && totalRestDays < 4
                    ? 'text-red-700'
                    : 'text-zinc-950'
                }`}
              >
                {totalRestDays}d
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Max Streak</span>{' '}
              <span
                className={`font-semibold ${
                  maxStreak > 6 ? 'text-amber-700' : 'text-zinc-950'
                }`}
              >
                {maxStreak}d
              </span>
            </div>
          </div>
        </div>

        {isBurnoutRisk && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-3 text-xs text-amber-950">
            <span className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                Burnout Risk Flagged: {emp.name} has{' '}
                {maxStreak >= 7 ? `${maxStreak} consecutive work days` : ''}
                {maxStreak >= 7 && days.length >= 28 && totalRestDays < 4 ? ' and ' : ''}
                {days.length >= 28 && totalRestDays < 4
                  ? `only ${totalRestDays} rest day(s) this month`
                  : ''}
                . Click any upcoming day below to convert a shift to Weekly Off or Comp-Off.
              </span>
            </span>
          </div>
        )}

        {/* Assigned Brands Summary */}
        <div className="rounded-xl border border-zinc-200 bg-white px-5 py-3.5 text-xs text-zinc-600">
          <span className="font-medium text-zinc-900">Assigned Accounts: </span>
          {empAsgs.length === 0
            ? 'No primary brand lock — Pod Escalation & Float resource'
            : empAsgs
                .map(
                  (a) =>
                    `${brandsById.get(a.brandId)?.name ?? a.brandId} (${a.processIds.join(
                      ', '
                    )})`
                )
                .join(' · ')}
        </div>

        {/* 7-column calendar grid */}
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="grid grid-cols-7 border-b border-zinc-200 bg-zinc-50">
            {DAY_NAMES_SHORT.map((dn) => (
              <div
                key={dn}
                className="px-3 py-2 text-center text-xs font-medium text-zinc-500"
              >
                {dn}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-zinc-100">
            {leadingBlanks.map((b) => (
              <div key={`blank-${b}`} className="min-h-24 bg-zinc-50/40" />
            ))}
            {days.map((date) => {
              const entry = roster.entries[getEntryKey(emp.id, date)];
              const status = entry?.status ?? 'WORK';
              const holiday = holidaysByDate.get(date);
              const hasTempCover = (entry?.tempCovers?.length ?? 0) > 0;
              const hasConflict = employeeConflictKeys.has(`${emp.id}::${date}`);

              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setEditingCell({ employee: emp, date })}
                  className="flex min-h-24 flex-col justify-between p-3 text-left transition-colors hover:bg-zinc-50"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium text-zinc-900 tabular-nums">
                      {getDayNumber(date)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${getCellStyle(
                        status,
                        hasTempCover,
                        hasConflict
                      )}`}
                    >
                      {getStatusCode(status)}
                    </span>
                  </div>
                  <div className="mt-2 space-y-0.5 text-[11px] leading-tight text-zinc-600">
                    {holiday && (
                      <div className="truncate text-sky-700">{holiday.name}</div>
                    )}
                    {hasTempCover && (
                      <div className="truncate font-medium text-blue-700">
                        +Cover:{' '}
                        {entry?.tempCovers
                          ?.map((c) => brandsById.get(c.brandId)?.name)
                          .join(', ')}
                      </div>
                    )}
                    {entry?.note && (
                      <div className="truncate text-zinc-400">{entry.note}</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  // Brand-Wise or Process-Wise Coverage Matrix
  const renderCoverageMatrix = () => {
    const rows: {
      key: string;
      groupTitle: string;
      subTitle: string;
      brandId: string;
      processId: string;
      ruleLabel: string;
      assigneeNames: string;
    }[] = [];

    if (viewMode === 'brand') {
      for (const brand of filteredBrands) {
        const assignees = Array.from(brandAssigneeCount.get(brand.id) ?? []);
        const structureLabel =
          assignees.length <= 1
            ? 'Single-resource'
            : `${assignees.length} employees`;

        for (const proc of brand.processes) {
          const procAssignees = assignments
            .filter(
              (a) => a.brandId === brand.id && a.processIds.includes(proc.processId)
            )
            .map((a) => employeesById.get(a.employeeId)?.name ?? a.employeeId);

          rows.push({
            key: `${brand.id}::${proc.processId}`,
            groupTitle: `${brand.name} · ${proc.processId}`,
            subTitle: `${structureLabel} · ${CALENDAR_RULE_SHORT[proc.calendarRule]}`,
            brandId: brand.id,
            processId: proc.processId,
            ruleLabel: CALENDAR_RULE_SHORT[proc.calendarRule],
            assigneeNames: procAssignees.join(', ') || 'Unassigned',
          });
        }
      }
    } else {
      // Process-Wise
      const activeProcs =
        selectedProcessId === 'ALL'
          ? processes
          : processes.filter((p) => p.id === selectedProcessId);

      for (const proc of activeProcs) {
        for (const brand of filteredBrands) {
          const cfg = brand.processes.find((p) => p.processId === proc.id);
          if (!cfg) continue;
          const procAssignees = assignments
            .filter(
              (a) => a.brandId === brand.id && a.processIds.includes(proc.id)
            )
            .map((a) => employeesById.get(a.employeeId)?.name ?? a.employeeId);

          rows.push({
            key: `${proc.id}::${brand.id}`,
            groupTitle: `${proc.code} · ${brand.name}`,
            subTitle: `${podsById.get(brand.podId)?.name ?? ''} · ${
              CALENDAR_RULE_SHORT[cfg.calendarRule]
            }`,
            brandId: brand.id,
            processId: proc.id,
            ruleLabel: CALENDAR_RULE_SHORT[cfg.calendarRule],
            assigneeNames: procAssignees.join(', ') || 'Unassigned',
          });
        }
      }
    }

    return (
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full border-collapse text-left">
          {renderDayHeaders()}
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={days.length + 1}
                  className="px-6 py-12 text-center text-sm text-zinc-500"
                >
                  No brands or processes match your current filter.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                let opDays = 0;
                let covDays = 0;
                for (const d of days) {
                  const c = coverageGrid[`${row.brandId}::${row.processId}::${d}`];
                  if (c?.isOperating) {
                    opDays += 1;
                    if (c.status === 'covered') covDays += 1;
                  }
                }
                const pct = opDays > 0 ? Math.round((covDays / opDays) * 1000) / 10 : 100;

                return (
                <tr
                  key={row.key}
                  className="group border-b border-zinc-100 hover:bg-zinc-50/80"
                >
                  <td className="sticky left-0 z-10 w-60 min-w-60 border-r border-zinc-200 bg-white px-4 py-2 group-hover:bg-zinc-50">
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate text-xs font-medium text-zinc-900">
                        {row.groupTitle}
                      </div>
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          pct < 100 ? 'font-semibold text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {pct.toFixed(pct === 100 ? 0 : 1)}%
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                      {row.subTitle} · {row.assigneeNames}
                    </div>
                  </td>
                  {days.map((date) => {
                    const cell =
                      coverageGrid[`${row.brandId}::${row.processId}::${date}`];
                    if (!cell || !cell.isOperating) {
                      return (
                        <td key={date} className="p-0.5 text-center">
                          <div className="flex h-8 w-9 items-center justify-center rounded bg-zinc-50 font-mono text-[10px] text-zinc-300">
                            —
                          </div>
                        </td>
                      );
                    }

                    let cellClasses =
                      'bg-emerald-50/75 text-emerald-800 hover:bg-emerald-100';
                    if (cell.status === 'uncovered') {
                      cellClasses =
                        'bg-red-50 text-red-700 ring-1 ring-inset ring-red-300 font-semibold hover:bg-red-100';
                    } else if (cell.status === 'understaffed') {
                      cellClasses =
                        'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-300 font-semibold hover:bg-amber-100';
                    }

                    return (
                      <td key={date} className="p-0.5 text-center">
                        <button
                          type="button"
                          onClick={() => setInspectBrandCell(cell)}
                          title={`${row.groupTitle} on ${formatShortDate(date)}: ${
                            cell.actual
                          }/${cell.required} covered`}
                          className={`flex h-8 w-9 items-center justify-center rounded font-mono text-[11px] tabular-nums transition-colors ${cellClasses}`}
                        >
                          {cell.actual}/{cell.required}
                        </button>
                      </td>
                    );
                  })}
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Segmented View Switcher + Contextual Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {VIEW_TABS.map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onViewModeChange(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'pod' && (
            <select
              value={selectedPodId}
              onChange={(e) => setSelectedPodId(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              {pods.map((p) => {
                const lead = employeesById.get(p.leadId);
                return (
                  <option key={p.id} value={p.id}>
                    {p.name} (Lead: {lead?.name ?? 'TBD'})
                  </option>
                );
              })}
            </select>
          )}

          {viewMode === 'brand' && (
            <select
              value={brandStructureFilter}
              onChange={(e) =>
                setBrandStructureFilter(e.target.value as 'all' | 'single' | 'multi')
              }
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Brands ({brands.length})</option>
              <option value="single">Single-Resource Brands</option>
              <option value="multi">Multi-Employee Brands</option>
            </select>
          )}

          {viewMode === 'process' && (
            <select
              value={selectedProcessId}
              onChange={(e) => setSelectedProcessId(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Processes</option>
              {processes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          )}

          {viewMode !== 'employee' && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  viewMode === 'brand' || viewMode === 'process'
                    ? 'Filter brand or pod...'
                    : 'Search employee or brand...'
                }
                className="h-9 w-52 rounded-lg border border-zinc-200 bg-white pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowBulkModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Bulk Shift / Swap
          </button>

          <button
            type="button"
            onClick={() => setShowAutoOptimizeModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <Zap className="h-3.5 w-3.5" />
            {openSlotConflictCount > 0
              ? `Auto-Optimize (${openSlotConflictCount})`
              : 'Auto-Optimize'}
          </button>
        </div>
      </div>

      {/* Legend Bar (plain text codes, no pill boxes) */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1 text-xs text-zinc-500">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <span className="font-mono font-semibold text-emerald-700">W</span> Working
          </span>
          <span>
            <span className="font-mono font-semibold text-blue-700">W+</span> Temp Cover
          </span>
          <span>
            <span className="font-mono font-semibold text-zinc-600">WO</span> Weekly Off
          </span>
          <span>
            <span className="font-mono font-semibold text-sky-700">PH</span> Public Holiday
          </span>
          <span>
            <span className="font-mono font-semibold text-amber-700">LV / CO</span> Leave / Comp-Off
          </span>
          <span>
            <span className="font-mono font-semibold text-red-700">!</span> Conflict / Gap
          </span>
        </div>
        <span className="text-zinc-400">Click any cell to edit or inspect coverage</span>
      </div>

      {/* Active View */}
      {viewMode === 'employee' ? (
        renderEmployeeView()
      ) : viewMode === 'brand' || viewMode === 'process' ? (
        renderCoverageMatrix()
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full border-collapse text-left">
            {renderDayHeaders()}
            <tbody>
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td
                    colSpan={days.length + 1}
                    className="px-6 py-12 text-center text-sm text-zinc-500"
                  >
                    No employees match your search filter.
                  </td>
                </tr>
              ) : viewMode === 'company' ? (
                pods.map((pod) => {
                  const podEmps = filteredEmployees.filter((e) => e.podId === pod.id);
                  if (podEmps.length === 0) return null;
                  const lead = employeesById.get(pod.leadId);
                  return (
                    <React.Fragment key={pod.id}>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70">
                        <td
                          colSpan={days.length + 1}
                          className="sticky left-0 px-4 py-1.5 text-xs font-semibold text-zinc-700"
                        >
                          {pod.name}{' '}
                          <span className="font-normal text-zinc-500">
                            · Lead: {lead?.name ?? 'Unassigned'} · {podEmps.length} staff
                          </span>
                        </td>
                      </tr>
                      {podEmps.map(renderEmployeeRow)}
                    </React.Fragment>
                  );
                })
              ) : (
                filteredEmployees.map(renderEmployeeRow)
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Brand Coverage Cell Inspector Drawer/Modal */}
      {inspectBrandCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4"
          onClick={() => setInspectBrandCell(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-zinc-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-950">
                  {brandsById.get(inspectBrandCell.brandId)?.name} ·{' '}
                  {inspectBrandCell.processId}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {formatShortDate(inspectBrandCell.date)} · Required:{' '}
                  {inspectBrandCell.required} · Scheduled: {inspectBrandCell.actual}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectBrandCell(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 text-xs">
              <div>
                <div className="font-medium text-zinc-700">Assigned Team</div>
                <div className="mt-1.5 space-y-1.5">
                  {inspectBrandCell.assignedEmployeeIds.map((eid) => {
                    const emp = employeesById.get(eid);
                    const entry = roster.entries[getEntryKey(eid, inspectBrandCell.date)];
                    const isWorking = entry?.status === 'WORK';
                    return (
                      <div
                        key={eid}
                        className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2"
                      >
                        <span className="font-medium text-zinc-900">
                          {emp?.name ?? eid}
                        </span>
                        <span
                          className={`font-mono ${
                            isWorking ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {entry?.status ?? 'WORK'}
                        </span>
                      </div>
                    );
                  })}
                  {inspectBrandCell.tempCoverEmployeeIds.map((eid) => (
                    <div
                      key={`tc-${eid}`}
                      className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2"
                    >
                      <span className="font-medium text-zinc-900">
                        {employeesById.get(eid)?.name ?? eid}
                      </span>
                      <span className="font-mono text-blue-700">TEMP COVER</span>
                    </div>
                  ))}
                </div>
              </div>

              {inspectCellConflict ? (
                <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/60 p-3.5">
                  <div className="flex items-center gap-2 font-medium text-red-800">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{inspectCellConflict.title}</span>
                  </div>
                  <p className="text-red-700">{inspectCellConflict.description}</p>
                  {inspectCellConflict.recommendations.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="font-medium text-zinc-800">
                        Recommended Backups
                      </div>
                      {inspectCellConflict.recommendations.map((rec) => (
                        <button
                          key={rec.employeeId}
                          type="button"
                          onClick={() => {
                            onAssignBackup(
                              rec.employeeId,
                              inspectBrandCell.date,
                              inspectBrandCell.brandId,
                              inspectBrandCell.processId
                            );
                            setInspectBrandCell(null);
                          }}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left hover:border-blue-500 hover:bg-blue-50/40"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-medium text-zinc-900">
                              {rec.employeeName}
                            </div>
                            <div className="truncate text-[11px] text-zinc-500">
                              {rec.reason}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 font-medium text-blue-700 shrink-0">
                            <UserPlus className="h-3.5 w-3.5" />
                            Assign
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-emerald-800">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>Coverage requirement met for this shift.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Employee Cell Edit Modal */}
      {editingCell && (
        <CellEditModal
          employee={editingCell.employee}
          date={editingCell.date}
          roster={roster}
          pods={pods}
          processes={processes}
          brands={brands}
          employees={employees}
          assignments={assignments}
          holidays={holidays}
          onSave={(empId, dt, st, nt, tc) => {
            onSaveCell(empId, dt, st, nt, tc);
            setEditingCell(null);
          }}
          onClose={() => setEditingCell(null)}
        />
      )}

      {/* Bulk Shift / Swap Modal */}
      {showBulkModal && (
        <BulkShiftSwapModal
          roster={roster}
          pods={pods}
          processes={processes}
          brands={brands}
          employees={employees}
          assignments={assignments}
          holidays={holidays}
          onApplySwap={onApplyBulkSwap}
          onApplyBulkShift={onApplyBulkShift}
          onClose={() => setShowBulkModal(false)}
        />
      )}

      {/* Auto-Optimize Modal */}
      {showAutoOptimizeModal && (
        <AutoOptimizeModal
          roster={roster}
          pods={pods}
          processes={processes}
          brands={brands}
          employees={employees}
          assignments={assignments}
          holidays={holidays}
          onApplyProposal={onApplyOptimization}
          onClose={() => setShowAutoOptimizeModal(false)}
        />
      )}
    </div>
  );
};
