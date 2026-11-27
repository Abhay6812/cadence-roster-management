import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  History,
  RefreshCw,
  RotateCcw,
  Users,
  Check,
  Menu,
  X,
  Box,
} from 'lucide-react';
import {
  Assignment,
  AuditMetricSnapshot,
  Brand,
  ChangeImpactReport,
  CoveringAllocation,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
  RosterAuditActionType,
  RosterAuditEntry,
  RosterDayStatus,
  RosterSummary,
  RosterViewMode,
  WorkspaceTab,
} from './types/roster';
import {
  INITIAL_ASSIGNMENTS,
  INITIAL_BRANDS,
  INITIAL_EMPLOYEES,
  INITIAL_HOLIDAYS,
  INITIAL_PODS,
  INITIAL_PROCESSES,
} from './data/sampleData';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  YAxis,
} from 'recharts';
import {
  applyBackupCover,
  applyBulkShiftUpdate,
  applyBulkSwap,
  applyManualCellEdit,
  AutoOptimizeProposal,
  BulkShiftOperation,
  computeEmployeeBurnoutRisks,
  EmployeeBurnoutRisk,
  evaluateCoverageGrid,
  evaluateIncrementalChange,
  generateMonthlyRoster,
  validateRoster,
} from './engine/scheduler';
import {
  formatMonthLabel,
  formatShortDate,
  getEntryKey,
  getMonthDays,
  shiftMonth,
} from './utils/dateUtils';
import { exportRosterToCsv } from './utils/csvExport';
import { RosterMatrix } from './components/RosterMatrix';
import { ConflictsView } from './components/ConflictsView';
import { BrandsRulesView } from './components/BrandsRulesView';
import { TeamPodsView } from './components/TeamPodsView';
import { Roster3DTemplates } from './components/Roster3DTemplates';
import { AuditTrailView } from './components/AuditTrailView';

const STORAGE_KEY = 'cadence_roster_state_v1';
const DEFAULT_MONTH = '2026-12';
const MAX_AUDIT_ENTRIES = 200;

interface PersistedState {
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  selectedMonth: string;
  rostersByMonth: Record<string, MonthlyRoster>;
  auditLog: RosterAuditEntry[];
  activeActor: string;
}

function captureSnapshot(summary: RosterSummary): AuditMetricSnapshot {
  return {
    coverageRate: summary.coverageRate,
    hardConstraintPassRate: summary.hardConstraintPassRate,
    criticalConflicts: summary.criticalConflicts,
    preferenceHonorRate: summary.preferenceHonorRate,
  };
}

function buildAuditEntry(params: {
  month: string;
  actor: string;
  actionType: RosterAuditActionType;
  targetLabel: string;
  summary: string;
  before: RosterSummary;
  after: RosterSummary;
}): RosterAuditEntry {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    month: params.month,
    timestamp: new Date().toISOString(),
    actor: params.actor,
    actionType: params.actionType,
    targetLabel: params.targetLabel,
    summary: params.summary,
    before: captureSnapshot(params.before),
    after: captureSnapshot(params.after),
  };
}

function createInitialState(): PersistedState {
  const initialRoster = generateMonthlyRoster({
    month: DEFAULT_MONTH,
    pods: INITIAL_PODS,
    processes: INITIAL_PROCESSES,
    brands: INITIAL_BRANDS,
    employees: INITIAL_EMPLOYEES,
    assignments: INITIAL_ASSIGNMENTS,
    holidays: INITIAL_HOLIDAYS,
  });

  return {
    pods: INITIAL_PODS,
    processes: INITIAL_PROCESSES,
    brands: INITIAL_BRANDS,
    employees: INITIAL_EMPLOYEES,
    assignments: INITIAL_ASSIGNMENTS,
    holidays: INITIAL_HOLIDAYS,
    selectedMonth: DEFAULT_MONTH,
    rostersByMonth: {
      [DEFAULT_MONTH]: initialRoster,
    },
    auditLog: [],
    activeActor: 'Operations Lead',
  };
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed.employees || !parsed.brands || !parsed.rostersByMonth) {
      return createInitialState();
    }
    // Hydrate newly added summary accuracy fields if missing from older cached state
    const hydratedRosters: Record<string, MonthlyRoster> = {};
    for (const [m, r] of Object.entries(parsed.rostersByMonth)) {
      if (r.summary.hardConstraintPassRate === undefined) {
        const { conflicts, summary } = validateRoster(m, r.entries, {
          pods: parsed.pods ?? INITIAL_PODS,
          processes: parsed.processes ?? INITIAL_PROCESSES,
          brands: parsed.brands,
          employees: parsed.employees,
          assignments: parsed.assignments ?? INITIAL_ASSIGNMENTS,
          holidays: parsed.holidays ?? INITIAL_HOLIDAYS,
        });
        hydratedRosters[m] = { ...r, conflicts, summary };
      } else {
        hydratedRosters[m] = r;
      }
    }
    return {
      pods: parsed.pods ?? INITIAL_PODS,
      processes: parsed.processes ?? INITIAL_PROCESSES,
      brands: parsed.brands,
      employees: parsed.employees,
      assignments: parsed.assignments ?? INITIAL_ASSIGNMENTS,
      holidays: parsed.holidays ?? INITIAL_HOLIDAYS,
      selectedMonth: parsed.selectedMonth ?? DEFAULT_MONTH,
      rostersByMonth: hydratedRosters,
      auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
      activeActor: parsed.activeActor || 'Operations Lead',
    };
  } catch {
    return createInitialState();
  }
}

export default function App() {
  const [state, setState] = useState<PersistedState>(() => loadState());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('roster');
  const [rosterViewMode, setRosterViewMode] = useState<RosterViewMode>('company');
  const [lastImpactReport, setLastImpactReport] = useState<ChangeImpactReport | null>(
    null
  );
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showAccuracyDetails, setShowAccuracyDetails] = useState(true);
  const [showBurnoutDetails, setShowBurnoutDetails] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    () => state.employees[0]?.id ?? ''
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues
    }
  }, [state]);

  useEffect(() => {
    if (!bannerMessage) return;
    const t = setTimeout(() => setBannerMessage(null), 4000);
    return () => clearTimeout(t);
  }, [bannerMessage]);

  const currentRoster = useMemo(() => {
    const existing = state.rostersByMonth[state.selectedMonth];
    if (existing) return existing;
    return generateMonthlyRoster({
      month: state.selectedMonth,
      pods: state.pods,
      processes: state.processes,
      brands: state.brands,
      employees: state.employees,
      assignments: state.assignments,
      holidays: state.holidays,
    });
  }, [state]);

  const dailyCoverageTrend = useMemo(() => {
    const days = getMonthDays(currentRoster.month);
    const grid = evaluateCoverageGrid(currentRoster.month, currentRoster.entries, {
      pods: state.pods,
      processes: state.processes,
      brands: state.brands,
      employees: state.employees,
      assignments: state.assignments,
      holidays: state.holidays,
    });
    const cells = Object.values(grid);
    return days.map((date) => {
      let operating = 0;
      let covered = 0;
      for (const cell of cells) {
        if (cell.date === date && cell.isOperating) {
          operating += 1;
          if (cell.status === 'covered') covered += 1;
        }
      }
      const rate =
        operating > 0 ? Math.round((covered / operating) * 1000) / 10 : 100;
      return {
        date,
        dayLabel: formatShortDate(date),
        rate,
        covered,
        operating,
      };
    });
  }, [
    currentRoster.month,
    currentRoster.entries,
    state.pods,
    state.processes,
    state.brands,
    state.employees,
    state.assignments,
    state.holidays,
  ]);

  type KpiLevel = 'nominal' | 'warning' | 'critical';
  interface KpiStatusItem {
    key: 'coverage' | 'constraints' | 'sla' | 'fairness';
    label: string;
    level: KpiLevel;
    reason: string;
    actionTab: WorkspaceTab;
    actionLabel: string;
  }

  const kpiHealth = useMemo(() => {
    const s = currentRoster.summary;

    const coverageLevel: KpiLevel =
      s.coverageRate < 95.0 ? 'critical' : s.coverageRate < 98.0 ? 'warning' : 'nominal';
    const coverageReason =
      coverageLevel === 'nominal'
        ? 'Meets >=98.0% coverage standard'
        : `${s.coverageRate.toFixed(1)}% (standard >=98.0%)`;

    const constraintLevel: KpiLevel =
      s.hardConstraintPassRate < 95.0 || s.criticalConflicts > 2
        ? 'critical'
        : s.hardConstraintPassRate < 99.0 || s.criticalConflicts > 0
        ? 'warning'
        : 'nominal';
    const constraintReason =
      constraintLevel === 'nominal'
        ? 'Meets >=99.0% constraint pass & 0 critical breaches'
        : `${s.hardConstraintPassRate.toFixed(1)}% pass, ${s.criticalConflicts} critical (standard >=99.0%, 0 critical)`;

    const slaLevel: KpiLevel =
      s.multiEmployeeCoverageRate < 93.0 || s.singleResourceCoverageRate < 90.0
        ? 'critical'
        : s.multiEmployeeCoverageRate < 98.0 || s.singleResourceCoverageRate < 95.0
        ? 'warning'
        : 'nominal';
    const slaReason =
      slaLevel === 'nominal'
        ? 'Multi >=98.0% and single >=95.0% SLA met'
        : `Multi ${s.multiEmployeeCoverageRate.toFixed(1)}% / Single ${s.singleResourceCoverageRate.toFixed(1)}% (target >=98% / >=95%)`;

    const fairnessReasons: string[] = [];
    if (s.avgWeeklyOffsPerEmployee < 4.0) {
      fairnessReasons.push(`${s.avgWeeklyOffsPerEmployee.toFixed(1)} offs/emp (<4.0)`);
    }
    if (s.preferenceHonorRate < 80.0) {
      fairnessReasons.push(`${s.preferenceHonorRate.toFixed(0)}% pref (<80%)`);
    }
    if (s.fairnessStreakComplianceRate < 95.0) {
      fairnessReasons.push(`${s.fairnessStreakComplianceRate.toFixed(0)}% streak <=6d (<95%)`);
    }

    const fairnessLevel: KpiLevel =
      s.avgWeeklyOffsPerEmployee < 3.5 ||
      s.preferenceHonorRate < 70.0 ||
      s.fairnessStreakComplianceRate < 85.0
        ? 'critical'
        : fairnessReasons.length > 0
        ? 'warning'
        : 'nominal';
    const fairnessReason =
      fairnessReasons.length === 0
        ? 'Meets >=4.0 offs/emp, >=80% pref, >=95% <=6d streak'
        : fairnessReasons.join(' · ');

    const items: Record<KpiStatusItem['key'], KpiStatusItem> = {
      coverage: {
        key: 'coverage',
        label: 'Coverage Accuracy',
        level: coverageLevel,
        reason: coverageReason,
        actionTab: 'conflicts',
        actionLabel: 'Inspect Gaps',
      },
      constraints: {
        key: 'constraints',
        label: 'Hard Constraint Pass',
        level: constraintLevel,
        reason: constraintReason,
        actionTab: 'conflicts',
        actionLabel: 'Resolve Conflicts',
      },
      sla: {
        key: 'sla',
        label: 'Multi vs. Single-Staff SLA',
        level: slaLevel,
        reason: slaReason,
        actionTab: 'brands',
        actionLabel: 'Review Brands',
      },
      fairness: {
        key: 'fairness',
        label: 'Weekly-Off Fairness',
        level: fairnessLevel,
        reason: fairnessReason,
        actionTab: 'roster',
        actionLabel: 'Adjust Roster',
      },
    };

    const alerts = Object.values(items).filter((item) => item.level !== 'nominal');
    const hasCritical = alerts.some((a) => a.level === 'critical');

    return { items, alerts, hasCritical };
  }, [currentRoster.summary]);

  const burnoutSummary = useMemo(() => {
    const risks = computeEmployeeBurnoutRisks(
      currentRoster,
      state.employees,
      state.pods
    );
    const highCount = risks.filter((r) => r.riskLevel === 'high').length;
    const elevatedCount = risks.filter((r) => r.riskLevel === 'elevated').length;
    const level: KpiLevel =
      highCount > 0 ? 'critical' : elevatedCount > 0 ? 'warning' : 'nominal';
    const peakStreak =
      risks.length > 0
        ? risks[0].maxConsecutiveWorkDays
        : currentRoster.summary.maxConsecutiveStreak;
    return { risks, highCount, elevatedCount, level, peakStreak };
  }, [currentRoster, state.employees, state.pods]);

  const handleOpenEmployeeProfile = (risk: EmployeeBurnoutRisk) => {
    setSelectedEmployeeId(risk.employeeId);
    setRosterViewMode('employee');
    setActiveTab('roster');
    setBannerMessage(
      `Opened ${risk.employeeName}'s profile to adjust upcoming shifts (${risk.reasons.join(' · ')}).`
    );
  };

  const handleSelectMonth = (nextMonth: string) => {
    setState((prev) => {
      if (prev.rostersByMonth[nextMonth]) {
        return { ...prev, selectedMonth: nextMonth };
      }
      const generated = generateMonthlyRoster({
        month: nextMonth,
        pods: prev.pods,
        processes: prev.processes,
        brands: prev.brands,
        employees: prev.employees,
        assignments: prev.assignments,
        holidays: prev.holidays,
      });
      return {
        ...prev,
        selectedMonth: nextMonth,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [nextMonth]: generated,
        },
      };
    });
  };

  const handleGenerateRoster = (preserveLocked: boolean) => {
    setState((prev) => {
      const existing = prev.rostersByMonth[prev.selectedMonth];
      const generated = generateMonthlyRoster(
        {
          month: prev.selectedMonth,
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: prev.holidays,
        },
        preserveLocked ? existing?.entries : undefined
      );
      const nextAuditLog = existing
        ? [
            buildAuditEntry({
              month: prev.selectedMonth,
              actor: prev.activeActor,
              actionType: 'REGENERATE',
              targetLabel: `${formatMonthLabel(prev.selectedMonth)} Roster`,
              summary: preserveLocked
                ? 'Regenerated unlocked slots'
                : 'Regenerated full monthly schedule',
              before: existing.summary,
              after: generated.summary,
            }),
            ...prev.auditLog,
          ].slice(0, MAX_AUDIT_ENTRIES)
        : prev.auditLog;
      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: generated,
        },
        auditLog: nextAuditLog,
      };
    });
    setBannerMessage(
      preserveLocked
        ? `Regenerated unlocked slots for ${formatMonthLabel(state.selectedMonth)}.`
        : `Generated fresh roster for ${formatMonthLabel(state.selectedMonth)}.`
    );
  };

  const handleTogglePublish = () => {
    if (
      currentRoster.status === 'draft' &&
      currentRoster.summary.criticalConflicts > 0
    ) {
      setActiveTab('conflicts');
      setBannerMessage(
        `Resolve ${currentRoster.summary.criticalConflicts} critical conflict(s) before publishing.`
      );
      return;
    }

    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const nextStatus = baseRoster.status === 'published' ? 'draft' : 'published';
      const entry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'PUBLISH_TOGGLE',
        targetLabel: `${formatMonthLabel(prev.selectedMonth)} Status`,
        summary: `Changed status: ${baseRoster.status} → ${nextStatus}`,
        before: baseRoster.summary,
        after: baseRoster.summary,
      });
      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: {
            ...baseRoster,
            status: nextStatus,
          },
        },
        auditLog: [entry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage(
      currentRoster.status === 'published'
        ? 'Roster unlocked to Draft.'
        : `${formatMonthLabel(state.selectedMonth)} roster published.`
    );
  };

  const handleSaveCell = (
    employeeId: string,
    date: string,
    status: RosterDayStatus,
    note: string | undefined,
    tempCovers: CoveringAllocation[] | undefined
  ) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const prevEntry = baseRoster.entries[getEntryKey(employeeId, date)];
      const prevStatus = prevEntry?.status ?? 'WORK';
      const prevCoversCount = prevEntry?.tempCovers?.length ?? 0;
      const nextCoversCount = tempCovers?.length ?? 0;
      const empName =
        prev.employees.find((e) => e.id === employeeId)?.name ?? employeeId;

      const updated = applyManualCellEdit(
        baseRoster,
        employeeId,
        date,
        status,
        note,
        tempCovers,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: prev.holidays,
        }
      );

      const parts: string[] = [];
      if (prevStatus !== status) {
        parts.push(`Status: ${prevStatus} → ${status}`);
      }
      if (prevCoversCount !== nextCoversCount) {
        parts.push(`Temp covers: ${prevCoversCount} → ${nextCoversCount}`);
      }
      if ((prevEntry?.note ?? '') !== (note ?? '')) {
        parts.push(note ? `Note updated` : `Note cleared`);
      }
      if (parts.length === 0) {
        parts.push(`Confirmed ${status} (locked)`);
      }

      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'CELL_EDIT',
        targetLabel: `${empName} · ${date}`,
        summary: parts.join(' · '),
        before: baseRoster.summary,
        after: updated.summary,
      });

      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updated,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage('Schedule updated and re-validated.');
  };

  const handleAssignBackup = (
    backupEmployeeId: string,
    date: string,
    brandId: string,
    processId: string
  ) => {
    const empName =
      state.employees.find((e) => e.id === backupEmployeeId)?.name ?? 'Backup';
    const brandName =
      state.brands.find((b) => b.id === brandId)?.name ?? brandId;

    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const updated = applyBackupCover(
        baseRoster,
        backupEmployeeId,
        date,
        brandId,
        processId,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: prev.holidays,
        }
      );

      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'BACKUP_COVER',
        targetLabel: `${brandName} (${processId}) · ${date}`,
        summary: `Assigned ${empName} as temporary backup cover`,
        before: baseRoster.summary,
        after: updated.summary,
      });

      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updated,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage(`Assigned ${empName} to cover ${brandName} (${processId}).`);
  };

  const handleApplyBulkSwap = (params: {
    empAId: string;
    empBId: string;
    dates: string[];
    swapTempCovers: boolean;
    preserveHardLeaves: boolean;
    note?: string;
  }) => {
    const empAName =
      state.employees.find((e) => e.id === params.empAId)?.name ?? params.empAId;
    const empBName =
      state.employees.find((e) => e.id === params.empBId)?.name ?? params.empBId;
    let appliedCount = 0;

    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const { updatedRoster, swappedCount } = applyBulkSwap(
        baseRoster,
        params.empAId,
        params.empBId,
        params.dates,
        {
          swapTempCovers: params.swapTempCovers,
          preserveHardLeaves: params.preserveHardLeaves,
          note: params.note,
        },
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: prev.holidays,
        }
      );
      appliedCount = swappedCount;
      if (swappedCount === 0) return prev;

      const rangeText =
        params.dates.length === 1
          ? params.dates[0]
          : `${params.dates[0]} → ${params.dates[params.dates.length - 1]}`;
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'CELL_EDIT',
        targetLabel: `${empAName} ↔ ${empBName} (${swappedCount}d)`,
        summary: `Swapped schedules across ${rangeText}${
          params.swapTempCovers ? ' including temp covers' : ''
        }`,
        before: baseRoster.summary,
        after: updatedRoster.summary,
      });

      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });

    setBannerMessage(
      appliedCount > 0
        ? `Swapped schedules between ${empAName} and ${empBName} across ${appliedCount} day(s).`
        : 'No eligible days were swapped.'
    );
  };

  const handleApplyBulkShift = (params: {
    employeeIds: string[];
    dates: string[];
    operation: BulkShiftOperation;
  }) => {
    let appliedCells = 0;

    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const { updatedRoster, modifiedCells } = applyBulkShiftUpdate(
        baseRoster,
        params.employeeIds,
        params.dates,
        params.operation,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: prev.holidays,
        }
      );
      appliedCells = modifiedCells;
      if (modifiedCells === 0) return prev;

      const rangeText =
        params.dates.length === 1
          ? params.dates[0]
          : `${params.dates[0]} → ${params.dates[params.dates.length - 1]}`;
      const opDesc =
        params.operation.kind === 'set_status'
          ? `Bulk set ${params.operation.status} across ${rangeText}`
          : `Shifted schedule by ${
              params.operation.offsetDays > 0
                ? `+${params.operation.offsetDays}`
                : params.operation.offsetDays
            }d across ${rangeText}`;

      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'CELL_EDIT',
        targetLabel: `Bulk Shift · ${params.employeeIds.length} staff (${modifiedCells} cells)`,
        summary: opDesc,
        before: baseRoster.summary,
        after: updatedRoster.summary,
      });

      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });

    setBannerMessage(
      appliedCells > 0
        ? `Updated ${appliedCells} roster cell(s) across ${params.employeeIds.length} employee(s).`
        : 'No eligible cells were modified.'
    );
  };

  const handleApplyOptimization = (proposal: AutoOptimizeProposal) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'BACKUP_COVER',
        targetLabel: `Auto-Optimize · ${proposal.brandName} (${proposal.processId}) · ${proposal.date}`,
        summary: proposal.rationale,
        before: baseRoster.summary,
        after: proposal.updatedRoster.summary,
      });

      return {
        ...prev,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: proposal.updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });

    setBannerMessage(
      `Applied Auto-Optimize for ${proposal.brandName} (${proposal.processId}): ${proposal.employeeName}.`
    );
  };

  const applyAvailabilityImpact = (
    employeeId: string,
    date: string,
    titlePrefix: string
  ) => {
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return;

    const nextEmployees = state.employees.map((e) => {
      if (e.id !== employeeId) return e;
      if (e.unavailableDates.includes(date)) return e;
      return { ...e, unavailableDates: [...e.unavailableDates, date] };
    });

    const { updatedRoster, report } = evaluateIncrementalChange(
      currentRoster,
      nextEmployees,
      state.brands,
      state.assignments,
      {
        pods: state.pods,
        processes: state.processes,
        holidays: state.holidays,
      },
      `${titlePrefix}: ${emp.name} unavailable on ${date}`
    );

    setState((prev) => {
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'STAFF_UPDATE',
        targetLabel: `${emp.name} · ${date}`,
        summary: `${titlePrefix} marked unavailable`,
        before: currentRoster.summary,
        after: updatedRoster.summary,
      });
      return {
        ...prev,
        employees: nextEmployees,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setLastImpactReport(report);
    setBannerMessage(report.summary);
  };

  const handleSimulateRuleChange365 = (brandId: string) => {
    const targetBrand = state.brands.find((b) => b.id === brandId);
    if (!targetBrand) return;

    const nextBrands = state.brands.map((b) => {
      if (b.id !== brandId) return b;
      return {
        ...b,
        processes: b.processes.map((p) =>
          p.processId === 'CS' ? { ...p, calendarRule: '365_days' as const } : p
        ),
      };
    });

    const { updatedRoster, report } = evaluateIncrementalChange(
      currentRoster,
      state.employees,
      nextBrands,
      state.assignments,
      {
        pods: state.pods,
        processes: state.processes,
        holidays: state.holidays,
      },
      `${targetBrand.name} CS escalated to 365-day coverage`
    );

    setState((prev) => {
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'RULE_UPDATE',
        targetLabel: `${targetBrand.name} · CS`,
        summary: 'Operating rule escalated to 365-day coverage',
        before: currentRoster.summary,
        after: updatedRoster.summary,
      });
      return {
        ...prev,
        brands: nextBrands,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setLastImpactReport(report);
    setBannerMessage(report.summary);
  };

  const handleSaveBrand = (brand: Brand, nextBrandAssignments: Assignment[]) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const exists = prev.brands.some((b) => b.id === brand.id);
      const nextBrands = exists
        ? prev.brands.map((b) => (b.id === brand.id ? brand : b))
        : [...prev.brands, brand];

      const otherAssignments = prev.assignments.filter(
        (a) => a.brandId !== brand.id
      );
      const nextAssignments = [...otherAssignments, ...nextBrandAssignments];

      const { updatedRoster } = evaluateIncrementalChange(
        baseRoster,
        prev.employees,
        nextBrands,
        nextAssignments,
        {
          pods: prev.pods,
          processes: prev.processes,
          holidays: prev.holidays,
        },
        `Updated rules for ${brand.name}`
      );

      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'RULE_UPDATE',
        targetLabel: brand.name,
        summary: exists
          ? `Updated brand rules & ${nextBrandAssignments.length} assignment(s)`
          : `Added brand with ${brand.processes.length} process rule(s)`,
        before: baseRoster.summary,
        after: updatedRoster.summary,
      });

      return {
        ...prev,
        brands: nextBrands,
        assignments: nextAssignments,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage(`Saved ${brand.name} and re-validated active roster.`);
  };

  const handleDeleteBrand = (brandId: string) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const brandName = prev.brands.find((b) => b.id === brandId)?.name ?? brandId;
      const nextBrands = prev.brands.filter((b) => b.id !== brandId);
      const nextAssignments = prev.assignments.filter((a) => a.brandId !== brandId);
      const { conflicts, summary } = validateRoster(
        prev.selectedMonth,
        baseRoster.entries,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: nextBrands,
          employees: prev.employees,
          assignments: nextAssignments,
          holidays: prev.holidays,
        }
      );
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'RULE_UPDATE',
        targetLabel: brandName,
        summary: 'Removed brand from active schedule',
        before: baseRoster.summary,
        after: summary,
      });
      return {
        ...prev,
        brands: nextBrands,
        assignments: nextAssignments,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: {
            ...baseRoster,
            conflicts,
            summary,
          },
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage('Brand removed and roster re-validated.');
  };

  const handleSaveEmployee = (emp: Employee) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const exists = prev.employees.some((e) => e.id === emp.id);
      const nextEmployees = exists
        ? prev.employees.map((e) => (e.id === emp.id ? emp : e))
        : [...prev.employees, emp];

      const { updatedRoster, report } = evaluateIncrementalChange(
        baseRoster,
        nextEmployees,
        prev.brands,
        prev.assignments,
        {
          pods: prev.pods,
          processes: prev.processes,
          holidays: prev.holidays,
        },
        `Updated availability for ${emp.name}`
      );
      setLastImpactReport(report);

      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'STAFF_UPDATE',
        targetLabel: emp.name,
        summary: exists
          ? `Updated profile, leaves (${emp.plannedLeaves.length}), or unavailability (${emp.unavailableDates.length})`
          : `Added new ${emp.role} to roster`,
        before: baseRoster.summary,
        after: updatedRoster.summary,
      });

      return {
        ...prev,
        employees: nextEmployees,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: updatedRoster,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage(`Saved ${emp.name} and evaluated schedule impact.`);
  };

  const handleDeleteEmployee = (empId: string) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const empName = prev.employees.find((e) => e.id === empId)?.name ?? empId;
      const nextEmployees = prev.employees.filter((e) => e.id !== empId);
      const nextAssignments = prev.assignments.filter(
        (a) => a.employeeId !== empId
      );
      const { conflicts, summary } = validateRoster(
        prev.selectedMonth,
        baseRoster.entries,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: nextEmployees,
          assignments: nextAssignments,
          holidays: prev.holidays,
        }
      );
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'STAFF_UPDATE',
        targetLabel: empName,
        summary: 'Removed employee from team roster',
        before: baseRoster.summary,
        after: summary,
      });
      return {
        ...prev,
        employees: nextEmployees,
        assignments: nextAssignments,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: {
            ...baseRoster,
            conflicts,
            summary,
          },
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage('Employee removed and roster re-validated.');
  };

  const handleAddHoliday = (holiday: PublicHoliday) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const nextHolidays = [...prev.holidays, holiday];
      const generated = generateMonthlyRoster(
        {
          month: prev.selectedMonth,
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: nextHolidays,
        },
        baseRoster.entries
      );
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'RULE_UPDATE',
        targetLabel: `${holiday.name} · ${holiday.date}`,
        summary: 'Added public holiday to calendar',
        before: baseRoster.summary,
        after: generated.summary,
      });
      return {
        ...prev,
        holidays: nextHolidays,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: generated,
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage(`Added public holiday: ${holiday.name}.`);
  };

  const handleDeleteHoliday = (holidayId: string) => {
    setState((prev) => {
      const baseRoster = prev.rostersByMonth[prev.selectedMonth] ?? currentRoster;
      const hol = prev.holidays.find((h) => h.id === holidayId);
      const nextHolidays = prev.holidays.filter((h) => h.id !== holidayId);
      const { conflicts, summary } = validateRoster(
        prev.selectedMonth,
        baseRoster.entries,
        {
          pods: prev.pods,
          processes: prev.processes,
          brands: prev.brands,
          employees: prev.employees,
          assignments: prev.assignments,
          holidays: nextHolidays,
        }
      );
      const auditEntry = buildAuditEntry({
        month: prev.selectedMonth,
        actor: prev.activeActor,
        actionType: 'RULE_UPDATE',
        targetLabel: hol ? `${hol.name} · ${hol.date}` : holidayId,
        summary: 'Removed public holiday from calendar',
        before: baseRoster.summary,
        after: summary,
      });
      return {
        ...prev,
        holidays: nextHolidays,
        rostersByMonth: {
          ...prev.rostersByMonth,
          [prev.selectedMonth]: {
            ...baseRoster,
            conflicts,
            summary,
          },
        },
        auditLog: [auditEntry, ...prev.auditLog].slice(0, MAX_AUDIT_ENTRIES),
      };
    });
    setBannerMessage('Holiday removed and roster re-validated.');
  };

  const handleResetDemo = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(createInitialState());
    setLastImpactReport(null);
    setBannerMessage('Reset to default 32-employee, 20-brand sample dataset.');
  };

  const actorOptions = useMemo(() => {
    const leads = state.pods
      .map((pod) => {
        const emp = state.employees.find((e) => e.id === pod.leadId);
        return emp ? `${emp.name} (${pod.name} Lead)` : null;
      })
      .filter((x): x is string => Boolean(x));
    return ['Operations Lead', ...leads];
  }, [state.pods, state.employees]);

  const navItems: {
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'roster', label: 'Monthly Roster', icon: CalendarDays },
    {
      id: 'conflicts',
      label: 'Conflicts & Changes',
      icon: AlertTriangle,
      badge: currentRoster.summary.criticalConflicts,
    },
    { id: 'brands', label: 'Brands & Rules', icon: Building2 },
    { id: 'team', label: 'Team & Pods', icon: Users },
    { id: 'templates3d', label: '3D Templates', icon: Box },
    { id: 'audit', label: 'Audit Trail', icon: History },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-5">
          <span className="font-display text-base font-bold tracking-tight text-zinc-950 whitespace-nowrap">
            Cadence
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded p-1 text-zinc-500 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-red-300' : 'text-red-600 font-semibold'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-200 p-4 space-y-3">
        <div className="text-[11px] text-zinc-500 leading-relaxed">
          <div className="font-medium text-zinc-800">
            {state.employees.length} staff · {state.brands.length} brands
          </div>
          <div>{state.pods.length} operational pods</div>
        </div>
        <button
          type="button"
          onClick={handleResetDemo}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Sample Data
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-zinc-50 text-zinc-950">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Nav Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/35 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="h-full w-64 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-zinc-200 bg-white/95 px-4 backdrop-blur-xs lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate font-display text-sm font-semibold text-zinc-950">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
            <span className="hidden text-zinc-300 sm:inline">/</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleSelectMonth(shiftMonth(state.selectedMonth, -1))}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-28 text-center font-mono text-xs font-medium text-zinc-800 whitespace-nowrap">
                {formatMonthLabel(state.selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => handleSelectMonth(shiftMonth(state.selectedMonth, 1))}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                exportRosterToCsv(
                  currentRoster,
                  state.employees,
                  state.pods,
                  state.brands,
                  state.assignments
                )
              }
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={() => handleGenerateRoster(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate
            </button>

            <button
              type="button"
              onClick={handleTogglePublish}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                currentRoster.status === 'published'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-zinc-950 text-white hover:bg-zinc-800'
              }`}
            >
              {currentRoster.status === 'published' && (
                <Check className="h-3.5 w-3.5" />
              )}
              {currentRoster.status === 'published' ? 'Published' : 'Publish Roster'}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 p-4 lg:p-8">
          {/* Action Feedback Banner */}
          {bannerMessage && (
            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs text-zinc-800">
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Minimalist 5-Column Operational Summary Strip + Live Accuracy & Burnout Breakdown */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <div className="grid grid-cols-2 divide-y divide-zinc-200 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
              <div className="flex min-w-0 items-center justify-between gap-2 px-5 py-3.5">
                <div className="min-w-0">
                  <div
                    className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500"
                    title={kpiHealth.items.coverage.reason}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        kpiHealth.items.coverage.level === 'critical'
                          ? 'bg-red-600'
                          : kpiHealth.items.coverage.level === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                    />
                    <span className="truncate">Coverage Accuracy</span>
                    {kpiHealth.items.coverage.level !== 'nominal' && (
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          kpiHealth.items.coverage.level === 'critical'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {kpiHealth.items.coverage.level === 'critical' ? 'Alert' : 'Low'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-mono text-xl font-semibold text-zinc-950 tabular-nums">
                      {currentRoster.summary.coverageRate.toFixed(1)}%
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {currentRoster.summary.coveredSlots}/
                      {currentRoster.summary.totalOperatingSlots}
                    </span>
                  </div>
                </div>

                <div
                  className="h-10 w-16 shrink-0 xl:w-20"
                  aria-label="Daily coverage accuracy trend"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={dailyCoverageTrend}
                      margin={{ top: 4, right: 2, left: 2, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id="covSparkFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#16A34A" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#16A34A" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <YAxis
                        hide
                        domain={[
                          (dataMin: number) => Math.max(0, Math.floor(dataMin - 5)),
                          100,
                        ]}
                      />
                      <Tooltip
                        cursor={{ stroke: '#d4d4d8', strokeWidth: 1 }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const pt = payload[0].payload as (typeof dailyCoverageTrend)[number];
                          return (
                            <div className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-[11px] text-zinc-900 shadow-xs tabular-nums whitespace-nowrap">
                              <span className="text-zinc-500">{pt.dayLabel}:</span>{' '}
                              <span className="font-semibold">{pt.rate.toFixed(1)}%</span>{' '}
                              <span className="text-zinc-400">
                                ({pt.covered}/{pt.operating})
                              </span>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="rate"
                        stroke="#16A34A"
                        strokeWidth={1.6}
                        fill="url(#covSparkFill)"
                        fillOpacity={1}
                        isAnimationActive={false}
                        activeDot={{ r: 2.5, fill: '#16A34A', strokeWidth: 0 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('conflicts')}
                className="px-5 py-3.5 text-left transition-colors hover:bg-zinc-50"
                title={kpiHealth.items.constraints.reason}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      kpiHealth.items.constraints.level === 'critical'
                        ? 'bg-red-600'
                        : kpiHealth.items.constraints.level === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                  />
                  <span className="truncate">Hard Constraint Pass</span>
                  {kpiHealth.items.constraints.level !== 'nominal' && (
                    <span
                      className={`font-mono text-[10px] shrink-0 ${
                        kpiHealth.items.constraints.level === 'critical'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {kpiHealth.items.constraints.level === 'critical' ? 'Alert' : 'Low'}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-xl font-semibold text-zinc-950 tabular-nums">
                    {currentRoster.summary.hardConstraintPassRate.toFixed(1)}%
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      currentRoster.summary.criticalConflicts > 0
                        ? 'text-red-700 font-medium'
                        : 'text-emerald-700 font-medium'
                    }`}
                  >
                    {currentRoster.summary.criticalConflicts} critical
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('brands')}
                className="px-5 py-3.5 text-left transition-colors hover:bg-zinc-50"
                title={kpiHealth.items.sla.reason}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      kpiHealth.items.sla.level === 'critical'
                        ? 'bg-red-600'
                        : kpiHealth.items.sla.level === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                  />
                  <span className="truncate">Multi vs. Single-Staff SLA</span>
                  {kpiHealth.items.sla.level !== 'nominal' && (
                    <span
                      className={`font-mono text-[10px] shrink-0 ${
                        kpiHealth.items.sla.level === 'critical'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {kpiHealth.items.sla.level === 'critical' ? 'Alert' : 'Low'}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-xl font-semibold text-zinc-950">
                    {currentRoster.summary.multiEmployeeCoverageRate.toFixed(0)}%
                  </span>
                  <span className="text-[11px] text-zinc-500 truncate">
                    multi · {currentRoster.summary.singleResourceCoverageRate.toFixed(1)}% single
                  </span>
                </div>
              </button>

              <div className="px-5 py-3.5" title={kpiHealth.items.fairness.reason}>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      kpiHealth.items.fairness.level === 'critical'
                        ? 'bg-red-600'
                        : kpiHealth.items.fairness.level === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                  />
                  <span className="truncate">Weekly-Off Fairness</span>
                  {kpiHealth.items.fairness.level !== 'nominal' && (
                    <span
                      className={`font-mono text-[10px] shrink-0 ${
                        kpiHealth.items.fairness.level === 'critical'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {kpiHealth.items.fairness.level === 'critical' ? 'Alert' : 'Low'}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-xl font-semibold text-zinc-950">
                    {currentRoster.summary.avgWeeklyOffsPerEmployee.toFixed(1)}
                  </span>
                  <span className="text-[11px] text-zinc-500 truncate">
                    offs/emp · {currentRoster.summary.preferenceHonorRate.toFixed(0)}% pref
                  </span>
                </div>
              </div>

              <div className="col-span-2 flex items-center justify-between gap-2 px-5 py-3.5 lg:col-span-1">
                <button
                  type="button"
                  onClick={() => setShowBurnoutDetails((v) => !v)}
                  className="min-w-0 text-left hover:opacity-85"
                  title="Flagged staff with 7+ consecutive work days or <4 monthly rest days"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        burnoutSummary.level === 'critical'
                          ? 'bg-red-600'
                          : burnoutSummary.level === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                    />
                    <span className="truncate">Burnout Risk</span>
                    {burnoutSummary.level !== 'nominal' && (
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          burnoutSummary.level === 'critical'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {burnoutSummary.level === 'critical' ? 'High' : 'Watch'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                    <span className="text-xl font-semibold text-zinc-950">
                      {burnoutSummary.risks.length}
                    </span>
                    <span className="text-[11px] text-zinc-500 truncate">
                      {burnoutSummary.risks.length > 0
                        ? `flagged · peak ${burnoutSummary.peakStreak}d`
                        : `flagged · max ${burnoutSummary.peakStreak}d`}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAccuracyDetails((v) => !v)}
                  className="rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 whitespace-nowrap shrink-0"
                >
                  {showAccuracyDetails ? 'Hide' : 'Details'}
                </button>
              </div>
            </div>

            {burnoutSummary.risks.length > 0 && (
              <div className="border-t border-zinc-200 bg-zinc-50/60 px-5 py-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-800 whitespace-nowrap">
                      <Flame
                        className={`h-3.5 w-3.5 shrink-0 ${
                          burnoutSummary.highCount > 0 ? 'text-red-600' : 'text-amber-600'
                        }`}
                      />
                      Burnout Risk ({burnoutSummary.risks.length})
                    </span>
                    {(showBurnoutDetails
                      ? burnoutSummary.risks
                      : burnoutSummary.risks.slice(0, 3)
                    ).map((risk) => (
                      <button
                        key={risk.employeeId}
                        type="button"
                        onClick={() => handleOpenEmployeeProfile(risk)}
                        className="inline-flex items-center gap-1 font-medium text-zinc-800 hover:text-blue-700 hover:underline underline-offset-2"
                        title={`${risk.podName} · ${risk.role} · Click to open profile and adjust shifts`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                            risk.riskLevel === 'high' ? 'bg-red-600' : 'bg-amber-500'
                          }`}
                        />
                        <span>{risk.employeeName}</span>
                        <span className="font-mono text-zinc-500 tabular-nums">
                          ({risk.reasons[0]})
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-zinc-400" />
                      </button>
                    ))}
                  </div>
                  {burnoutSummary.risks.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowBurnoutDetails((v) => !v)}
                      className="font-mono text-[11px] font-medium text-zinc-600 hover:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      {showBurnoutDetails
                        ? 'Collapse list'
                        : `+${burnoutSummary.risks.length - 3} more`}
                    </button>
                  )}
                </div>

                {showBurnoutDetails && (
                  <div className="mt-2 grid gap-1.5 border-t border-zinc-200/80 pt-2 sm:grid-cols-2 lg:grid-cols-3">
                    {burnoutSummary.risks.map((risk) => (
                      <div
                        key={`detail-${risk.employeeId}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                risk.riskLevel === 'high' ? 'bg-red-600' : 'bg-amber-500'
                              }`}
                            />
                            <span className="truncate font-medium text-zinc-900">
                              {risk.employeeName}
                            </span>
                            <span className="truncate text-[10px] text-zinc-400">
                              {risk.podName}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500 tabular-nums">
                            {risk.reasons.join(' · ')} · {risk.totalRestDays}d rest
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenEmployeeProfile(risk)}
                          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline underline-offset-2 whitespace-nowrap shrink-0"
                        >
                          Adjust shifts
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showBurnoutDetails && burnoutSummary.risks.length === 0 && (
              <div className="flex items-center justify-between gap-4 border-t border-zinc-200 bg-zinc-50/60 px-5 py-2 text-[11px] text-zinc-600">
                <span>
                  All {state.employees.length} employees are within safe limits (≤6 consecutive work days and ≥4 rest days this month).
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRosterViewMode('employee');
                    setActiveTab('roster');
                  }}
                  className="font-medium text-blue-700 hover:underline underline-offset-2 whitespace-nowrap shrink-0"
                >
                  Open Employee View
                </button>
              </div>
            )}

            {kpiHealth.alerts.length > 0 && (
              <div
                role="status"
                className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t px-5 py-2 text-[11px] ${
                  kpiHealth.hasCritical
                    ? 'border-red-200/80 bg-red-50/50 text-red-900'
                    : 'border-amber-200/80 bg-amber-50/50 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap">
                    <AlertTriangle
                      className={`h-3.5 w-3.5 shrink-0 ${
                        kpiHealth.hasCritical ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                    KPI Warning ({kpiHealth.alerts.length})
                  </span>
                  {kpiHealth.alerts.map((alert) => (
                    <span
                      key={alert.key}
                      className="inline-flex items-center gap-1.5 font-mono tabular-nums"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          alert.level === 'critical' ? 'bg-red-600' : 'bg-amber-500'
                        }`}
                      />
                      <span className="font-sans font-medium">{alert.label}:</span>{' '}
                      <span>{alert.reason}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab(alert.actionTab)}
                        className="font-sans font-medium underline underline-offset-2 hover:opacity-80"
                      >
                        {alert.actionLabel}
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {showAccuracyDetails && (
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-zinc-100 bg-zinc-50/70 px-5 py-2.5 text-[11px] text-zinc-600">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums">
                  <span>
                    Multi-employee ({currentRoster.summary.multiEmployeeBrandsCount} brands):{' '}
                    <strong className="text-zinc-900">
                      {currentRoster.summary.multiEmployeeCoverageRate.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    Single-resource ({currentRoster.summary.singleResourceBrandsCount} brands):{' '}
                    <strong className="text-zinc-900">
                      {currentRoster.summary.singleResourceCoverageRate.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    Preference honor:{' '}
                    <strong className="text-zinc-900">
                      {currentRoster.summary.preferenceHonorRate.toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    Streak ≤6d compliance:{' '}
                    <strong className="text-zinc-900">
                      {currentRoster.summary.fairnessStreakComplianceRate.toFixed(1)}%
                    </strong>{' '}
                    (max {currentRoster.summary.maxConsecutiveStreak}d)
                  </span>
                </div>
                <div className="font-mono text-zinc-500 tabular-nums">
                  Deterministic solve: {currentRoster.summary.solveTimeMs.toFixed(1)} ms
                </div>
              </div>
            )}
          </div>

          {/* Active Workspace View */}
          {activeTab === 'roster' && (
            <RosterMatrix
              roster={currentRoster}
              pods={state.pods}
              processes={state.processes}
              brands={state.brands}
              employees={state.employees}
              assignments={state.assignments}
              holidays={state.holidays}
              viewMode={rosterViewMode}
              onViewModeChange={setRosterViewMode}
              onSaveCell={handleSaveCell}
              onAssignBackup={handleAssignBackup}
              onApplyBulkSwap={handleApplyBulkSwap}
              onApplyBulkShift={handleApplyBulkShift}
              onApplyOptimization={handleApplyOptimization}
              selectedEmployeeId={selectedEmployeeId}
              onSelectEmployeeId={setSelectedEmployeeId}
            />
          )}

          {activeTab === 'conflicts' && (
            <ConflictsView
              roster={currentRoster}
              pods={state.pods}
              brands={state.brands}
              employees={state.employees}
              lastImpactReport={lastImpactReport}
              onAssignBackup={handleAssignBackup}
              onSimulateSingleResourceLeave={(empId, dt) =>
                applyAvailabilityImpact(empId, dt, 'Unplanned Leave')
              }
              onSimulateMultiEmployeeLeave={(empId, dt) =>
                applyAvailabilityImpact(empId, dt, 'Multi-Employee Team Absence')
              }
              onSimulateRuleChange365={handleSimulateRuleChange365}
              onClearImpactReport={() => setLastImpactReport(null)}
            />
          )}

          {activeTab === 'brands' && (
            <BrandsRulesView
              pods={state.pods}
              processes={state.processes}
              brands={state.brands}
              employees={state.employees}
              assignments={state.assignments}
              onSaveBrand={handleSaveBrand}
              onDeleteBrand={handleDeleteBrand}
            />
          )}

          {activeTab === 'team' && (
            <TeamPodsView
              pods={state.pods}
              processes={state.processes}
              brands={state.brands}
              employees={state.employees}
              assignments={state.assignments}
              holidays={state.holidays}
              onSaveEmployee={handleSaveEmployee}
              onDeleteEmployee={handleDeleteEmployee}
              onAddHoliday={handleAddHoliday}
              onDeleteHoliday={handleDeleteHoliday}
              onAddPod={(pod) =>
                setState((prev) => ({ ...prev, pods: [...prev.pods, pod] }))
              }
              onUpdatePodLead={(podId, leadId) =>
                setState((prev) => ({
                  ...prev,
                  pods: prev.pods.map((p) =>
                    p.id === podId ? { ...p, leadId } : p
                  ),
                }))
              }
            />
          )}

          {activeTab === 'templates3d' && (
            <Roster3DTemplates
              roster={currentRoster}
              pods={state.pods}
              processes={state.processes}
              brands={state.brands}
              employees={state.employees}
              assignments={state.assignments}
              holidays={state.holidays}
            />
          )}

          {activeTab === 'audit' && (
            <AuditTrailView
              selectedMonth={state.selectedMonth}
              entries={state.auditLog}
              activeActor={state.activeActor}
              actorOptions={actorOptions}
              onChangeActiveActor={(actor) =>
                setState((prev) => ({ ...prev, activeActor: actor }))
              }
              onClearAuditLog={() => {
                setState((prev) => ({ ...prev, auditLog: [] }));
                setBannerMessage('Audit trail cleared.');
              }}
              onNavigateToRoster={() => setActiveTab('roster')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
