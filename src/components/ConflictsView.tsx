import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  UserPlus,
  Zap,
  CalendarOff,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Brand,
  ChangeImpactReport,
  Employee,
  MonthlyRoster,
  Pod,
  RosterConflict,
} from '../types/roster';
import { formatShortDate } from '../utils/dateUtils';

interface ConflictsViewProps {
  roster: MonthlyRoster;
  pods: Pod[];
  brands: Brand[];
  employees: Employee[];
  lastImpactReport: ChangeImpactReport | null;
  onAssignBackup: (
    backupEmployeeId: string,
    date: string,
    brandId: string,
    processId: string
  ) => void;
  onSimulateSingleResourceLeave: (employeeId: string, date: string) => void;
  onSimulateMultiEmployeeLeave: (employeeId: string, date: string) => void;
  onSimulateRuleChange365: (brandId: string) => void;
  onClearImpactReport: () => void;
}

export const ConflictsView: React.FC<ConflictsViewProps> = ({
  roster,
  pods,
  brands,
  employees,
  lastImpactReport,
  onAssignBackup,
  onSimulateSingleResourceLeave,
  onSimulateMultiEmployeeLeave,
  onSimulateRuleChange365,
  onClearImpactReport,
}) => {
  const [filter, setFilter] = useState<'all' | 'critical' | 'warning'>('all');
  const [customEmpId, setCustomEmpId] = useState<string>('emp-5'); // Kabir (Solis Wellness - single resource)
  const [customDate, setCustomDate] = useState<string>(`${roster.month}-17`);

  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const podsById = useMemo(() => new Map(pods.map((p) => [p.id, p])), [pods]);

  const filteredConflicts = useMemo(() => {
    return roster.conflicts.filter((c) => {
      if (filter === 'all') return true;
      return c.severity === filter;
    });
  }, [roster.conflicts, filter]);

  const criticalCount = roster.summary.criticalConflicts;
  const warningCount = roster.summary.warningConflicts;

  const renderConflictRow = (c: RosterConflict) => {
    const isCrit = c.severity === 'critical';
    const brand = c.brandId ? brandsById.get(c.brandId) : undefined;
    const pod = brand ? podsById.get(brand.podId) : undefined;

    return (
      <div
        key={c.id}
        className="flex flex-col justify-between gap-4 border-b border-zinc-200 bg-white px-5 py-4 last:border-b-0 lg:flex-row lg:items-start"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {isCrit ? (
              <span className="inline-flex items-center gap-1 font-medium text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Critical
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Warning
              </span>
            )}
            <span className="text-zinc-300">·</span>
            <span className="font-mono text-zinc-700">{formatShortDate(c.date)}</span>
            {pod && (
              <>
                <span className="text-zinc-300">·</span>
                <span className="text-zinc-500">{pod.name}</span>
              </>
            )}
            <span className="text-zinc-300">·</span>
            <span className="font-mono text-[11px] text-zinc-500">{c.type}</span>
          </div>

          <h4 className="text-sm font-semibold text-zinc-950">{c.title}</h4>
          <p className="text-xs leading-relaxed text-zinc-600">{c.description}</p>
        </div>

        {/* Actionable Backup Recommendations */}
        {c.recommendations.length > 0 && c.brandId && c.processId && (
          <div className="w-full shrink-0 space-y-1.5 lg:w-80">
            <div className="text-[11px] font-medium text-zinc-500">
              Suggested Backup Resolution
            </div>
            {c.recommendations.map((rec) => (
              <button
                key={rec.employeeId}
                type="button"
                onClick={() =>
                  onAssignBackup(rec.employeeId, c.date, c.brandId!, c.processId!)
                }
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-left text-xs transition-colors hover:border-blue-600 hover:bg-blue-50/50"
              >
                <div className="min-w-0">
                  <div className="font-medium text-zinc-900 truncate">
                    {rec.employeeName}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">{rec.reason}</div>
                </div>
                <span className="inline-flex items-center gap-1 font-medium text-blue-700 whitespace-nowrap shrink-0">
                  <UserPlus className="h-3.5 w-3.5" />
                  Assign
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Real-Time Verification Metrics */}
      <div className="grid grid-cols-2 divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-zinc-500">Slot Coverage</div>
          <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
            {roster.summary.coverageRate.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {roster.summary.coveredSlots}/{roster.summary.totalOperatingSlots} met
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-zinc-500">Hard Constraints</div>
          <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
            {roster.summary.hardConstraintPassRate.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {roster.summary.uncoveredBrandDays} gap · {roster.summary.understaffedBrandDays} short
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-zinc-500">Multi-Employee SLA</div>
          <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
            {roster.summary.multiEmployeeCoverageRate.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {roster.summary.multiEmployeeBrandsCount} staggered brands
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-zinc-500">Single-Resource SLA</div>
          <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
            {roster.summary.singleResourceCoverageRate.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {roster.summary.singleResourceBrandsCount} dedicated brands
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-zinc-500">Fairness & Prefs</div>
          <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
            {roster.summary.preferenceHonorRate.toFixed(1)}%
          </div>
          <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {roster.summary.fairnessStreakComplianceRate.toFixed(0)}% streak ≤6d
          </div>
        </div>
      </div>

      {/* Live Change & Disruption Evaluation Panel */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-100 pb-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              Change & Disruption Evaluator
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Simulate an unplanned leave or client working-rule update to inspect blast radius without rebuilding unaffected schedules.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <button
            type="button"
            onClick={() => onSimulateSingleResourceLeave('emp-5', `${roster.month}-16`)}
            className="flex flex-col items-start rounded-lg border border-zinc-200 p-3.5 text-left transition-colors hover:border-zinc-400 hover:bg-zinc-50"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <CalendarOff className="h-4 w-4 text-zinc-600" />
              Single-Resource Leave
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Mark Kabir Malhotra unavailable on {roster.month}-16 (sole owner for Solis Wellness). Flags immediate 0/1 gap + pod backups.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSimulateMultiEmployeeLeave('emp-10', `${roster.month}-16`)}
            className="flex flex-col items-start rounded-lg border border-zinc-200 p-3.5 text-left transition-colors hover:border-zinc-400 hover:bg-zinc-50"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <Zap className="h-4 w-4 text-zinc-600" />
              Multi-Employee Resilience
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Put Priya Menon (1 of 3 staff on Volt Athletics) on leave on {roster.month}-16. Evaluates whether remaining teammates hold CS min 2.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSimulateRuleChange365('brand-aura')}
            className="flex flex-col items-start rounded-lg border border-zinc-200 p-3.5 text-left transition-colors hover:border-zinc-400 hover:bg-zinc-50"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <SlidersHorizontal className="h-4 w-4 text-zinc-600" />
              Brand Rule Escalation
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Switch Aura Organics CS to 365-day operations. Immediately validates public holiday & weekly-off gaps on the active roster.
            </p>
          </button>
        </div>

        {/* Custom Employee Unavailability Simulator */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
          <span className="text-xs font-medium text-zinc-700">Custom leave test:</span>
          <select
            value={customEmpId}
            onChange={(e) => setCustomEmpId(e.target.value)}
            className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
          >
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} ({podsById.get(e.podId)?.name})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="h-9 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onSimulateSingleResourceLeave(customEmpId, customDate)}
            className="h-9 rounded-lg bg-zinc-950 px-4 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            Apply Unavailability & Evaluate
          </button>
        </div>

        {/* Impact Report Diff */}
        {lastImpactReport && (
          <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-zinc-950">
                  Impact Assessment: {lastImpactReport.title}
                </div>
                <div className="mt-1 font-mono text-xs text-zinc-600 tabular-nums">
                  Critical conflicts: {lastImpactReport.previousCriticalCount} →{' '}
                  <span
                    className={
                      lastImpactReport.newCriticalCount >
                      lastImpactReport.previousCriticalCount
                        ? 'font-semibold text-red-700'
                        : 'font-semibold text-emerald-700'
                    }
                  >
                    {lastImpactReport.newCriticalCount}
                  </span>{' '}
                  · {lastImpactReport.summary}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearImpactReport}
                className="text-xs text-zinc-500 hover:text-zinc-900"
              >
                Dismiss
              </button>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-zinc-700">
              {lastImpactReport.resilienceNotes.map((note, idx) => (
                <li key={idx}>• {note}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Conflict Queue */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              Active Validation Findings
            </h2>
            <p className="text-xs text-zinc-500 tabular-nums">
              {criticalCount} mandatory conflict(s) · {warningCount} preference or streak warning(s)
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
            {(
              [
                { id: 'all', label: `All (${roster.conflicts.length})` },
                { id: 'critical', label: `Critical (${criticalCount})` },
                { id: 'warning', label: `Warnings (${warningCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredConflicts.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            <p className="mt-3 text-sm font-medium text-zinc-900">
              No {filter === 'all' ? '' : filter} conflicts in this month&apos;s roster
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              All brand operating calendars, minimum staffing levels, and leave rules are satisfied.
            </p>
          </div>
        ) : (
          <div>{filteredConflicts.map(renderConflictRow)}</div>
        )}
      </div>
    </div>
  );
};
