import React, { useMemo, useState } from 'react';
import { CheckCircle2, X, Zap, ArrowRight } from 'lucide-react';
import {
  Assignment,
  Brand,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
} from '../types/roster';
import {
  AutoOptimizeProposal,
  findAutoOptimizeProposals,
} from '../engine/scheduler';
import { formatShortDate } from '../utils/dateUtils';

interface AutoOptimizeModalProps {
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  onApplyProposal: (proposal: AutoOptimizeProposal) => void;
  onClose: () => void;
}

const STRATEGY_LABELS: Record<AutoOptimizeProposal['strategy'], string> = {
  OFF_DAY_SWAP: 'Off-Day Swap',
  SPARE_CAPACITY_COVER: 'Spare Capacity Cover',
  CROSS_POD_BACKUP: 'Cross-Pod Backup',
};

function formatDelta(
  before: number,
  after: number,
  unit: '%' | 'd' | '',
  higherIsBetter = true
): { text: string; toneClass: string } {
  const diff = unit === '' ? after - before : Math.round((after - before) * 10) / 10;
  if (Math.abs(diff) < 0.05) {
    return { text: '0', toneClass: 'text-zinc-400' };
  }
  const sign = diff > 0 ? '+' : '';
  const improved = higherIsBetter ? diff > 0 : diff < 0;
  return {
    text: `${sign}${unit === '' ? diff : diff.toFixed(1)}${unit}`,
    toneClass: improved ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold',
  };
}

export const AutoOptimizeModal: React.FC<AutoOptimizeModalProps> = ({
  roster,
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  onApplyProposal,
  onClose,
}) => {
  const proposals = useMemo(
    () =>
      findAutoOptimizeProposals(roster, {
        pods,
        processes,
        brands,
        employees,
        assignments,
        holidays,
      }),
    [roster, pods, processes, brands, employees, assignments, holidays]
  );

  // Group proposals by conflict/open slot
  const slotGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        conflictId: string;
        label: string;
        proposals: AutoOptimizeProposal[];
      }
    >();
    for (const p of proposals) {
      if (!map.has(p.conflictId)) {
        map.set(p.conflictId, {
          conflictId: p.conflictId,
          label: `${formatShortDate(p.date)} · ${p.brandName} (${p.processId})`,
          proposals: [],
        });
      }
      map.get(p.conflictId)!.proposals.push(p);
    }
    return Array.from(map.values());
  }, [proposals]);

  const [selectedConflictId, setSelectedConflictId] = useState<string>(
    slotGroups[0]?.conflictId ?? ''
  );
  const activeGroup =
    slotGroups.find((g) => g.conflictId === selectedConflictId) ?? slotGroups[0];

  const [selectedProposalId, setSelectedProposalId] = useState<string>(
    activeGroup?.proposals[0]?.id ?? ''
  );

  const selectedProposal =
    activeGroup?.proposals.find((p) => p.id === selectedProposalId) ??
    activeGroup?.proposals[0] ??
    null;

  const metricRows = useMemo(() => {
    if (!selectedProposal) return [];
    const { before, after } = selectedProposal;
    return [
      {
        label: 'Coverage Accuracy',
        beforeVal: `${before.coverageRate.toFixed(1)}% (${before.coveredSlots}/${before.totalOperatingSlots})`,
        afterVal: `${after.coverageRate.toFixed(1)}% (${after.coveredSlots}/${after.totalOperatingSlots})`,
        delta: formatDelta(before.coverageRate, after.coverageRate, '%', true),
      },
      {
        label: 'Hard Constraint Pass',
        beforeVal: `${before.hardConstraintPassRate.toFixed(1)}%`,
        afterVal: `${after.hardConstraintPassRate.toFixed(1)}%`,
        delta: formatDelta(
          before.hardConstraintPassRate,
          after.hardConstraintPassRate,
          '%',
          true
        ),
      },
      {
        label: 'Critical Conflicts',
        beforeVal: `${before.criticalConflicts}`,
        afterVal: `${after.criticalConflicts}`,
        delta: formatDelta(before.criticalConflicts, after.criticalConflicts, '', false),
      },
      {
        label: 'Warning Conflicts',
        beforeVal: `${before.warningConflicts}`,
        afterVal: `${after.warningConflicts}`,
        delta: formatDelta(before.warningConflicts, after.warningConflicts, '', false),
      },
      {
        label: 'Weekly-Off Fairness',
        beforeVal: `${before.avgWeeklyOffsPerEmployee.toFixed(1)} offs/emp`,
        afterVal: `${after.avgWeeklyOffsPerEmployee.toFixed(1)} offs/emp`,
        delta: formatDelta(
          before.avgWeeklyOffsPerEmployee,
          after.avgWeeklyOffsPerEmployee,
          'd',
          true
        ),
      },
      {
        label: 'Preference Honor',
        beforeVal: `${before.preferenceHonorRate.toFixed(1)}%`,
        afterVal: `${after.preferenceHonorRate.toFixed(1)}%`,
        delta: formatDelta(
          before.preferenceHonorRate,
          after.preferenceHonorRate,
          '%',
          true
        ),
      },
    ];
  }, [selectedProposal]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-zinc-950">
              <Zap className="h-4 w-4 text-zinc-900" />
              Auto-Optimize Schedule
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Deterministic swap and cover recommendations ranked by SLA gain and fairness preservation.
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

        {slotGroups.length === 0 || !selectedProposal ? (
          <div className="px-6 py-12 text-center">
            <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" />
            <h4 className="mt-3 text-sm font-semibold text-zinc-950">
              No Open Coverage Slots Detected
            </h4>
            <p className="mt-1 text-xs text-zinc-500">
              All operating brand-process shifts in this month are currently covered.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="space-y-5 px-6 py-5 text-xs">
              {/* Target Open Slot / Conflict Selector */}
              <div>
                <label className="block font-medium text-zinc-700">
                  Target Open Slot / Conflict ({slotGroups.length} available)
                </label>
                <select
                  value={activeGroup?.conflictId ?? ''}
                  onChange={(e) => {
                    const nextCid = e.target.value;
                    setSelectedConflictId(nextCid);
                    const nextGroup = slotGroups.find((g) => g.conflictId === nextCid);
                    if (nextGroup?.proposals[0]) {
                      setSelectedProposalId(nextGroup.proposals[0].id);
                    }
                  }}
                  className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
                >
                  {slotGroups.map((g) => (
                    <option key={g.conflictId} value={g.conflictId}>
                      {g.label} — {g.proposals[0]?.conflictTitle}
                    </option>
                  ))}
                </select>
              </div>

              {/* Ranked Swap Proposals */}
              <div>
                <div className="font-medium text-zinc-700">
                  Recommended Engine Swaps & Covers
                </div>
                <div className="mt-2 space-y-2">
                  {activeGroup.proposals.map((prop, idx) => {
                    const isSelected = prop.id === selectedProposal.id;
                    const covGain = prop.after.coverageRate - prop.before.coverageRate;
                    return (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => setSelectedProposalId(prop.id)}
                        className={`flex w-full items-start justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-zinc-200 bg-white hover:bg-zinc-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-zinc-500">
                              #{idx + 1}
                            </span>
                            <span className="font-semibold text-zinc-950">
                              {prop.employeeName}
                            </span>
                            <span className="text-zinc-400">·</span>
                            <span className="text-[11px] font-medium text-zinc-600">
                              {STRATEGY_LABELS[prop.strategy]}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-zinc-600">
                            {prop.rationale}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                          <div className="font-semibold text-emerald-700">
                            {covGain >= 0 ? `+${covGain.toFixed(1)}%` : `${covGain.toFixed(1)}%`} cov
                          </div>
                          <div className="text-zinc-500">
                            {prop.before.criticalConflicts} → {prop.after.criticalConflicts} crit
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Before vs After Preview Table */}
              <div className="overflow-hidden rounded-lg border border-zinc-200">
                <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2.5">
                  <span className="font-semibold text-zinc-900">
                    Before vs. After Metrics Preview
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <span>Current</span>
                    <ArrowRight className="h-3 w-3" />
                    <span className="font-medium text-zinc-900">Simulated</span>
                  </span>
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 text-[11px] text-zinc-500">
                      <th className="px-4 py-2 font-medium">Metric</th>
                      <th className="px-4 py-2 text-right font-medium">Before</th>
                      <th className="px-4 py-2 text-right font-medium">After</th>
                      <th className="px-4 py-2 text-right font-medium">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono tabular-nums">
                    {metricRows.map((row) => (
                      <tr key={row.label} className="hover:bg-zinc-50/70">
                        <td className="px-4 py-2 font-sans font-medium text-zinc-800">
                          {row.label}
                        </td>
                        <td className="px-4 py-2 text-right text-zinc-500">
                          {row.beforeVal}
                        </td>
                        <td className="px-4 py-2 text-right font-semibold text-zinc-950">
                          {row.afterVal}
                        </td>
                        <td className={`px-4 py-2 text-right ${row.delta.toneClass}`}>
                          {row.delta.text}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4">
              <span className="text-xs text-zinc-500">
                Applies swap/cover, locks updated day(s), and logs to Audit Trail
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
                  onClick={() => {
                    onApplyProposal(selectedProposal);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Apply Optimization
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
