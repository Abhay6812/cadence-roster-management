import React, { useMemo, useState } from 'react';
import { X, AlertTriangle, CheckCircle2, Lock, Unlock, Plus, Trash2 } from 'lucide-react';
import {
  Assignment,
  Brand,
  CoveringAllocation,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessDefinition,
  PublicHoliday,
  RosterDayStatus,
  RosterEntry,
} from '../types/roster';
import { applyManualCellEdit, getEmployeeDailyAllocations } from '../engine/scheduler';
import { formatShortDate, getEntryKey } from '../utils/dateUtils';

interface CellEditModalProps {
  employee: Employee;
  date: string;
  roster: MonthlyRoster;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  onSave: (
    employeeId: string,
    date: string,
    status: RosterDayStatus,
    note: string | undefined,
    tempCovers: CoveringAllocation[] | undefined
  ) => void;
  onClose: () => void;
}

const STATUS_OPTIONS: { value: RosterDayStatus; label: string; code: string }[] = [
  { value: 'WORK', label: 'Working', code: 'W' },
  { value: 'WEEKLY_OFF', label: 'Weekly Off', code: 'WO' },
  { value: 'PUBLIC_HOLIDAY', label: 'Public Holiday', code: 'PH' },
  { value: 'PLANNED_LEAVE', label: 'Planned Leave', code: 'LV' },
  { value: 'COMP_OFF', label: 'Comp-Off', code: 'CO' },
  { value: 'UNAVAILABLE', label: 'Unavailable', code: 'UA' },
];

export const CellEditModal: React.FC<CellEditModalProps> = ({
  employee,
  date,
  roster,
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  onSave,
  onClose,
}) => {
  const currentEntry: RosterEntry = roster.entries[getEntryKey(employee.id, date)] ?? {
    date,
    employeeId: employee.id,
    status: 'WORK',
  };

  const [status, setStatus] = useState<RosterDayStatus>(currentEntry.status);
  const [note, setNote] = useState<string>(currentEntry.note ?? '');
  const [tempCovers, setTempCovers] = useState<CoveringAllocation[]>(
    currentEntry.tempCovers ? [...currentEntry.tempCovers] : []
  );
  const [coverBrandId, setCoverBrandId] = useState<string>(brands[0]?.id ?? '');
  const [coverProcessId, setCoverProcessId] = useState<string>('CS');

  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const baseAssignments = useMemo(
    () => assignments.filter((a) => a.employeeId === employee.id),
    [assignments, employee.id]
  );

  // Live impact preview before saving
  const preview = useMemo(() => {
    const simulated = applyManualCellEdit(
      roster,
      employee.id,
      date,
      status,
      note || undefined,
      tempCovers.length > 0 ? tempCovers : undefined,
      { pods, processes, brands, employees, assignments, holidays }
    );
    const dayConflictsBefore = roster.conflicts.filter(
      (c) => c.date === date && c.severity === 'critical'
    );
    const dayConflictsAfter = simulated.conflicts.filter(
      (c) => c.date === date && c.severity === 'critical'
    );
    const beforeIds = new Set(dayConflictsBefore.map((c) => c.id));
    const afterIds = new Set(dayConflictsAfter.map((c) => c.id));

    const introduced = dayConflictsAfter.filter((c) => !beforeIds.has(c.id));
    const resolved = dayConflictsBefore.filter((c) => !afterIds.has(c.id));
    return { introduced, resolved, totalOnDay: dayConflictsAfter };
  }, [
    roster,
    employee.id,
    date,
    status,
    note,
    tempCovers,
    pods,
    processes,
    brands,
    employees,
    assignments,
    holidays,
  ]);

  const selectedCoverBrand = brandsById.get(coverBrandId);

  const handleAddTempCover = () => {
    if (!coverBrandId || !coverProcessId) return;
    setTempCovers((prev) => {
      const existing = prev.find((c) => c.brandId === coverBrandId);
      if (existing) {
        if (existing.processIds.includes(coverProcessId)) return prev;
        return prev.map((c) =>
          c.brandId === coverBrandId
            ? { ...c, processIds: [...c.processIds, coverProcessId] }
            : c
        );
      }
      return [
        ...prev,
        { brandId: coverBrandId, processIds: [coverProcessId], isTemporaryCover: true },
      ];
    });
    if (status !== 'WORK') setStatus('WORK');
  };

  const handleRemoveTempCover = (brandId: string) => {
    setTempCovers((prev) => prev.filter((c) => c.brandId !== brandId));
  };

  const activeAllocations = getEmployeeDailyAllocations(
    employee.id,
    { ...currentEntry, status, tempCovers },
    assignments
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-zinc-950">{employee.name}</h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              {formatShortDate(date)} · {employee.role} ·{' '}
              {currentEntry.locked ? 'Manual lock active' : 'Auto-scheduled'}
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

        <div className="space-y-5 px-6 py-5">
          {/* Status Selector */}
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Schedule Status
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {STATUS_OPTIONS.map((opt) => {
                const active = status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatus(opt.value)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="font-mono text-[11px] opacity-75">{opt.code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Base + Temporary Cover Allocations */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-700">
                Brand & Process Coverage ({status === 'WORK' ? activeAllocations.length : 0} active)
              </span>
            </div>

            {status !== 'WORK' ? (
              <p className="mt-2 text-xs text-zinc-500">
                Employee is marked {status.replace('_', ' ').toLowerCase()} and will not cover any assigned brands on this date.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {baseAssignments.length === 0 && tempCovers.length === 0 && (
                  <p className="text-xs text-zinc-500">
                    Float / escalation resource — no base brand assignments. Add temporary cover below if needed.
                  </p>
                )}
                {baseAssignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-zinc-900">
                      {brandsById.get(a.brandId)?.name ?? a.brandId}
                    </span>
                    <span className="font-mono text-zinc-600">
                      {a.processIds.join(' / ')} · Base
                    </span>
                  </div>
                ))}
                {tempCovers.map((tc) => (
                  <div
                    key={tc.brandId}
                    className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-zinc-900">
                        {brandsById.get(tc.brandId)?.name ?? tc.brandId}
                      </span>
                      <span className="ml-2 font-mono text-blue-700">
                        {tc.processIds.join(' / ')} · Temp cover
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveTempCover(tc.brandId)}
                      className="rounded p-1 text-zinc-500 hover:bg-blue-100 hover:text-zinc-900"
                      title="Remove temporary cover"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                {/* Add temporary cover */}
                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={coverBrandId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCoverBrandId(nextId);
                      const nextBrand = brandsById.get(nextId);
                      if (nextBrand?.processes[0]) {
                        setCoverProcessId(nextBrand.processes[0].processId);
                      }
                    }}
                    className="h-9 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={coverProcessId}
                    onChange={(e) => setCoverProcessId(e.target.value)}
                    className="h-9 w-24 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-mono text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    {(selectedCoverBrand?.processes ?? []).map((p) => (
                      <option key={p.processId} value={p.processId}>
                        {p.processId}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddTempCover}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Cover
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Note */}
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Manager Note (optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Swapped weekly off to cover Lumina CS"
              className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Live Validation Preview */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-800">
              {preview.introduced.length > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                  <span className="text-red-700">
                    Saving introduces {preview.introduced.length} new critical conflict(s)
                  </span>
                </>
              ) : preview.resolved.length > 0 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    Resolves {preview.resolved.length} existing conflict(s) on this date
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>No new coverage gaps on {formatShortDate(date)}</span>
                </>
              )}
            </div>
            {preview.introduced.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-red-700">
                {preview.introduced.map((c) => (
                  <li key={c.id}>• {c.description}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4">
          <div className="flex items-center gap-1.5 text-xs text-zinc-500">
            {currentEntry.locked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            <span>Saved edits lock this cell during re-optimization</span>
          </div>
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
              onClick={() =>
                onSave(
                  employee.id,
                  date,
                  status,
                  note.trim() || undefined,
                  tempCovers.length > 0 ? tempCovers : undefined
                )
              }
              className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              Save Change
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
