import React, { useMemo, useState } from 'react';
import { History, Search, Trash2, CalendarDays } from 'lucide-react';
import {
  RosterAuditActionType,
  RosterAuditEntry,
} from '../types/roster';
import { formatMonthLabel } from '../utils/dateUtils';

interface AuditTrailViewProps {
  selectedMonth: string;
  entries: RosterAuditEntry[];
  activeActor: string;
  actorOptions: string[];
  onChangeActiveActor: (actor: string) => void;
  onClearAuditLog: () => void;
  onNavigateToRoster: () => void;
}

type AuditFilterType = 'ALL' | 'CELL_EDIT' | 'BACKUP_COVER' | 'OTHER';

const ACTION_LABELS: Record<RosterAuditActionType, string> = {
  CELL_EDIT: 'Cell Edit',
  BACKUP_COVER: 'Backup Cover',
  RULE_UPDATE: 'Rule / Brand',
  STAFF_UPDATE: 'Staff / Leave',
  REGENERATE: 'Regenerate',
  PUBLISH_TOGGLE: 'Status',
};

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function formatPercentDelta(delta: number): {
  text: string;
  toneClass: string;
} {
  const rounded = Math.round(delta * 10) / 10;
  if (Math.abs(rounded) < 0.05) {
    return { text: '0.0%', toneClass: 'text-zinc-400' };
  }
  const sign = rounded > 0 ? '+' : '';
  return {
    text: `${sign}${rounded.toFixed(1)}%`,
    toneClass: rounded > 0 ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium',
  };
}

function formatConflictDelta(delta: number): {
  text: string;
  toneClass: string;
} {
  if (delta === 0) {
    return { text: '0', toneClass: 'text-zinc-400' };
  }
  const sign = delta > 0 ? '+' : '';
  // Fewer critical conflicts is an improvement
  return {
    text: `${sign}${delta}`,
    toneClass: delta < 0 ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium',
  };
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({
  selectedMonth,
  entries,
  activeActor,
  actorOptions,
  onChangeActiveActor,
  onClearAuditLog,
  onNavigateToRoster,
}) => {
  const [filterType, setFilterType] = useState<AuditFilterType>('ALL');
  const [monthScope, setMonthScope] = useState<'current' | 'all'>('current');
  const [search, setSearch] = useState('');

  const scopedEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (monthScope === 'current' && entry.month !== selectedMonth) return false;
      if (filterType === 'CELL_EDIT' && entry.actionType !== 'CELL_EDIT') return false;
      if (filterType === 'BACKUP_COVER' && entry.actionType !== 'BACKUP_COVER') {
        return false;
      }
      if (
        filterType === 'OTHER' &&
        (entry.actionType === 'CELL_EDIT' || entry.actionType === 'BACKUP_COVER')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.targetLabel.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        ACTION_LABELS[entry.actionType].toLowerCase().includes(q)
      );
    });
  }, [entries, monthScope, selectedMonth, filterType, search]);

  const aggregateStats = useMemo(() => {
    let netCoverage = 0;
    let netPass = 0;
    let netConflicts = 0;
    for (const e of scopedEntries) {
      netCoverage += e.after.coverageRate - e.before.coverageRate;
      netPass += e.after.hardConstraintPassRate - e.before.hardConstraintPassRate;
      netConflicts += e.after.criticalConflicts - e.before.criticalConflicts;
    }
    return {
      count: scopedEntries.length,
      netCoverage,
      netPass,
      netConflicts,
    };
  }, [scopedEntries]);

  const netCovFmt = formatPercentDelta(aggregateStats.netCoverage);
  const netPassFmt = formatPercentDelta(aggregateStats.netPass);
  const netConfFmt = formatConflictDelta(aggregateStats.netConflicts);

  return (
    <div className="space-y-4">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium text-zinc-500">Logged Edits</div>
          <div className="mt-1 font-mono text-xl font-semibold text-zinc-950 tabular-nums">
            {aggregateStats.count}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium text-zinc-500">
            Net Coverage Impact
          </div>
          <div className={`mt-1 font-mono text-xl tabular-nums ${netCovFmt.toneClass}`}>
            {netCovFmt.text}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium text-zinc-500">
            Net Constraint Pass Impact
          </div>
          <div className={`mt-1 font-mono text-xl tabular-nums ${netPassFmt.toneClass}`}>
            {netPassFmt.text}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-medium text-zinc-500">
            Net Critical Conflict Delta
          </div>
          <div className={`mt-1 font-mono text-xl tabular-nums ${netConfFmt.toneClass}`}>
            {netConfFmt.text}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
            {(
              [
                { id: 'ALL', label: 'All Changes' },
                { id: 'CELL_EDIT', label: 'Cell Edits' },
                { id: 'BACKUP_COVER', label: 'Backup Covers' },
                { id: 'OTHER', label: 'Rules & Staff' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterType === tab.id
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={monthScope}
            onChange={(e) => setMonthScope(e.target.value as 'current' | 'all')}
            className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="current">{formatMonthLabel(selectedMonth)}</option>
            <option value="all">All Months</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-zinc-500 whitespace-nowrap">Editing as</span>
            <select
              value={activeActor}
              onChange={(e) => onChangeActiveActor(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              {actorOptions.map((actor) => (
                <option key={actor} value={actor}>
                  {actor}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, target, change..."
              className="h-9 w-52 rounded-lg border border-zinc-200 bg-white pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClearAuditLog}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Log
            </button>
          )}
        </div>
      </div>

      {/* Audit Ledger Table or Empty State */}
      {scopedEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center">
          <History className="h-6 w-6 text-zinc-400" />
          <h3 className="mt-3 text-sm font-semibold text-zinc-950">
            No manual edits recorded yet
          </h3>
          <p className="mt-1 max-w-md text-xs text-zinc-500 leading-relaxed">
            {entries.length === 0
              ? 'Any cell override in the Monthly Roster, backup cover assignment, or rule update is logged here with its timestamp, editor, and exact impact on coverage and constraint pass rates.'
              : 'No logged edits match your current filter or month selection.'}
          </p>
          {entries.length === 0 && (
            <button
              type="button"
              onClick={onNavigateToRoster}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-4 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Open Monthly Roster
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="px-5 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Changed By</th>
                <th className="px-4 py-3 font-medium">Target & Edit</th>
                <th className="px-4 py-3 text-right font-medium">Coverage Δ</th>
                <th className="px-4 py-3 text-right font-medium">Constraint Pass Δ</th>
                <th className="px-4 py-3 text-right font-medium">Conflicts Δ</th>
                <th className="px-5 py-3 text-right font-medium">Pref Honor Δ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {scopedEntries.map((entry) => {
                const covDelta = formatPercentDelta(
                  entry.after.coverageRate - entry.before.coverageRate
                );
                const passDelta = formatPercentDelta(
                  entry.after.hardConstraintPassRate - entry.before.hardConstraintPassRate
                );
                const conflictDelta = formatConflictDelta(
                  entry.after.criticalConflicts - entry.before.criticalConflicts
                );
                const prefDelta = formatPercentDelta(
                  entry.after.preferenceHonorRate - entry.before.preferenceHonorRate
                );

                return (
                  <tr key={entry.id} className="hover:bg-zinc-50/70">
                    <td className="px-5 py-3 align-top font-mono text-[11px] text-zinc-600 tabular-nums whitespace-nowrap">
                      <div>{formatTimestamp(entry.timestamp)}</div>
                      <div className="mt-0.5 text-zinc-400">
                        {formatMonthLabel(entry.month)}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{entry.actor}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {ACTION_LABELS[entry.actionType]}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-zinc-950">
                        {entry.targetLabel}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-600">
                        {entry.summary}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      <div className={covDelta.toneClass}>{covDelta.text}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {entry.before.coverageRate.toFixed(1)}% →{' '}
                        {entry.after.coverageRate.toFixed(1)}%
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      <div className={passDelta.toneClass}>{passDelta.text}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {entry.before.hardConstraintPassRate.toFixed(1)}% →{' '}
                        {entry.after.hardConstraintPassRate.toFixed(1)}%
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      <div className={conflictDelta.toneClass}>
                        {conflictDelta.text}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {entry.before.criticalConflicts} →{' '}
                        {entry.after.criticalConflicts}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right align-top font-mono tabular-nums whitespace-nowrap">
                      <div className={prefDelta.toneClass}>{prefDelta.text}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {entry.before.preferenceHonorRate.toFixed(1)}% →{' '}
                        {entry.after.preferenceHonorRate.toFixed(1)}%
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
