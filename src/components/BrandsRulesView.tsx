import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Edit3, X, Check } from 'lucide-react';
import {
  Assignment,
  Brand,
  BrandProcessConfig,
  Employee,
  OperatingCalendarRule,
  Pod,
  ProcessDefinition,
  ShiftWindow,
} from '../types/roster';
import { CALENDAR_RULE_LABELS, DAY_NAMES_SHORT } from '../utils/dateUtils';

interface BrandsRulesViewProps {
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  onSaveBrand: (brand: Brand, nextAssignmentsForBrand: Assignment[]) => void;
  onDeleteBrand: (brandId: string) => void;
}

const RULE_OPTIONS: OperatingCalendarRule[] = [
  '365_days',
  'daily_except_holidays',
  'no_sundays_no_holidays',
  'weekdays_only',
];

export const BrandsRulesView: React.FC<BrandsRulesViewProps> = ({
  pods,
  processes,
  brands,
  employees,
  assignments,
  onSaveBrand,
  onDeleteBrand,
}) => {
  const [search, setSearch] = useState('');
  const [podFilter, setPodFilter] = useState<string>('ALL');
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [draftAssignments, setDraftAssignments] = useState<Assignment[]>([]);
  const [isNewBrand, setIsNewBrand] = useState(false);

  const podsById = useMemo(() => new Map(pods.map((p) => [p.id, p])), [pods]);
  const employeesById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return brands.filter((b) => {
      if (podFilter !== 'ALL' && b.podId !== podFilter) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
      );
    });
  }, [brands, podFilter, search]);

  const openEditModal = (brand: Brand) => {
    setIsNewBrand(false);
    setEditingBrand(JSON.parse(JSON.stringify(brand)));
    setDraftAssignments(
      JSON.parse(
        JSON.stringify(assignments.filter((a) => a.brandId === brand.id))
      )
    );
  };

  const openNewBrandModal = () => {
    const newId = `brand-${Date.now()}`;
    setIsNewBrand(true);
    setEditingBrand({
      id: newId,
      name: '',
      podId: pods[0]?.id ?? 'pod-alpha',
      category: 'D2C Consumer',
      processes: [
        {
          processId: 'CS',
          calendarRule: 'no_sundays_no_holidays',
          minStaff: 1,
          shiftWindow: 'day',
        },
      ],
    });
    setDraftAssignments([]);
  };

  const toggleProcessOnDraft = (processId: string) => {
    if (!editingBrand) return;
    const exists = editingBrand.processes.some((p) => p.processId === processId);
    if (exists) {
      if (editingBrand.processes.length === 1) return; // keep at least 1
      setEditingBrand({
        ...editingBrand,
        processes: editingBrand.processes.filter((p) => p.processId !== processId),
      });
    } else {
      const def = processes.find((p) => p.id === processId);
      setEditingBrand({
        ...editingBrand,
        processes: [
          ...editingBrand.processes,
          {
            processId,
            calendarRule: 'no_sundays_no_holidays',
            minStaff: 1,
            shiftWindow: def?.defaultShift ?? 'day',
          },
        ],
      });
    }
  };

  const updateDraftProcess = (
    processId: string,
    patch: Partial<BrandProcessConfig>
  ) => {
    if (!editingBrand) return;
    setEditingBrand({
      ...editingBrand,
      processes: editingBrand.processes.map((p) =>
        p.processId === processId ? { ...p, ...patch } : p
      ),
    });
  };

  const addDraftAssignment = (employeeId: string) => {
    if (!editingBrand) return;
    if (draftAssignments.some((a) => a.employeeId === employeeId)) return;
    setDraftAssignments((prev) => [
      ...prev,
      {
        id: `asg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        employeeId,
        brandId: editingBrand.id,
        processIds: editingBrand.processes.map((p) => p.processId),
        isPrimary: true,
      },
    ]);
  };

  const toggleAssignmentProcess = (asgId: string, processId: string) => {
    setDraftAssignments((prev) =>
      prev.map((a) => {
        if (a.id !== asgId) return a;
        const has = a.processIds.includes(processId);
        const nextProcs = has
          ? a.processIds.filter((p) => p !== processId)
          : [...a.processIds, processId];
        return { ...a, processIds: nextProcs };
      })
    );
  };

  const singleResourceCount = useMemo(() => {
    return brands.filter((b) => {
      const emps = new Set(
        assignments.filter((a) => a.brandId === b.id).map((a) => a.employeeId)
      );
      return emps.size <= 1;
    }).length;
  }, [brands, assignments]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-5 py-3.5">
        <div className="text-xs text-zinc-600">
          <span className="font-semibold text-zinc-950">{brands.length} Brands</span>
          <span className="mx-2 text-zinc-300">·</span>
          <span>
            {singleResourceCount} single-resource (
            {Math.round((singleResourceCount / Math.max(1, brands.length)) * 100)}%)
          </span>
          <span className="mx-2 text-zinc-300">·</span>
          <span>{brands.length - singleResourceCount} multi-employee</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={podFilter}
            onChange={(e) => setPodFilter(e.target.value)}
            className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">All Pods</option>
            {pods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brands..."
            className="h-9 w-48 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={openNewBrandModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-4 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Brand
          </button>
        </div>
      </div>

      {/* Brands Table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
              <th className="px-5 py-3 font-medium">Brand</th>
              <th className="px-4 py-3 font-medium">Pod</th>
              <th className="px-4 py-3 font-medium">Staffing Model</th>
              <th className="px-4 py-3 font-medium">Process Operating Rules</th>
              <th className="px-4 py-3 font-medium">Assigned Employees</th>
              <th className="px-5 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filteredBrands.map((brand) => {
              const brandAsgs = assignments.filter((a) => a.brandId === brand.id);
              const uniqueEmps = new Set(brandAsgs.map((a) => a.employeeId));
              const modelLabel =
                uniqueEmps.size === 0
                  ? 'Unassigned'
                  : uniqueEmps.size === 1
                  ? 'Single dedicated'
                  : `Multi-employee (${uniqueEmps.size})`;

              return (
                <tr key={brand.id} className="hover:bg-zinc-50/70">
                  <td className="px-5 py-3.5 align-top">
                    <div className="font-semibold text-zinc-950">{brand.name}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {brand.category}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-zinc-700 whitespace-nowrap">
                    {podsById.get(brand.podId)?.name ?? brand.podId}
                  </td>
                  <td className="px-4 py-3.5 align-top text-zinc-700 whitespace-nowrap">
                    {modelLabel}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="space-y-1">
                      {brand.processes.map((proc) => (
                        <div key={proc.processId} className="text-zinc-700">
                          <span className="font-mono font-semibold text-zinc-900">
                            {proc.processId}
                          </span>
                          <span className="mx-1.5 text-zinc-300">·</span>
                          <span>{CALENDAR_RULE_LABELS[proc.calendarRule]}</span>
                          <span className="mx-1.5 text-zinc-300">·</span>
                          <span className="font-mono text-zinc-600 tabular-nums">
                            Min {proc.minStaff}
                            {proc.dayOfWeekMinStaff &&
                            Object.keys(proc.dayOfWeekMinStaff).length > 0
                              ? ` (${Object.entries(proc.dayOfWeekMinStaff)
                                  .map(
                                    ([d, cnt]) =>
                                      `${DAY_NAMES_SHORT[Number(d)]}:${cnt}`
                                  )
                                  .join(', ')})`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    {brandAsgs.length === 0 ? (
                      <span className="text-red-600">No active assignment</span>
                    ) : (
                      <div className="space-y-1">
                        {brandAsgs.map((a) => (
                          <div key={a.id} className="text-zinc-700">
                            <span className="font-medium text-zinc-900">
                              {employeesById.get(a.employeeId)?.name ?? a.employeeId}
                            </span>{' '}
                            <span className="font-mono text-[11px] text-zinc-500">
                              ({a.processIds.join(', ')})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right align-top whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(brand)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Configure
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Edit / Add Brand Modal */}
      {editingBrand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4"
          onClick={() => setEditingBrand(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <h3 className="text-sm font-semibold text-zinc-950">
                {isNewBrand ? 'Add New Brand' : `Configure ${editingBrand.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBrand(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-6 px-6 py-5 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-zinc-700">Brand Name</label>
                  <input
                    type="text"
                    value={editingBrand.name}
                    onChange={(e) =>
                      setEditingBrand({ ...editingBrand, name: e.target.value })
                    }
                    placeholder="e.g. Nova Organics"
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 text-zinc-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700">Category</label>
                  <input
                    type="text"
                    value={editingBrand.category}
                    onChange={(e) =>
                      setEditingBrand({ ...editingBrand, category: e.target.value })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 text-zinc-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700">
                    Operational Pod
                  </label>
                  <select
                    value={editingBrand.podId}
                    onChange={(e) =>
                      setEditingBrand({ ...editingBrand, podId: e.target.value })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-zinc-900 focus:border-blue-600 focus:outline-none"
                  >
                    {pods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Active Processes & Rules */}
              <div>
                <div className="font-medium text-zinc-800">
                  Processes & Client Operating Rules
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {processes.map((p) => {
                    const active = editingBrand.processes.some(
                      (bp) => bp.processId === p.id
                    );
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleProcessOnDraft(p.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        {p.code} · {p.name}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 space-y-2.5">
                  {editingBrand.processes.map((proc) => (
                    <div
                      key={proc.processId}
                      className="grid grid-cols-1 items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-12"
                    >
                      <div className="font-mono font-semibold text-zinc-900 sm:col-span-2">
                        {proc.processId}
                      </div>
                      <div className="sm:col-span-5">
                        <select
                          value={proc.calendarRule}
                          onChange={(e) =>
                            updateDraftProcess(proc.processId, {
                              calendarRule: e.target.value as OperatingCalendarRule,
                            })
                          }
                          className="h-8 w-full rounded border border-zinc-200 bg-white px-2 text-xs text-zinc-900"
                        >
                          {RULE_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {CALENDAR_RULE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5 sm:col-span-2">
                        <span className="text-zinc-500">Min</span>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={proc.minStaff}
                          onChange={(e) =>
                            updateDraftProcess(proc.processId, {
                              minStaff: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="h-8 w-14 rounded border border-zinc-200 bg-white px-2 font-mono text-zinc-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <select
                          value={proc.shiftWindow}
                          onChange={(e) =>
                            updateDraftProcess(proc.processId, {
                              shiftWindow: e.target.value as ShiftWindow,
                            })
                          }
                          className="h-8 w-full rounded border border-zinc-200 bg-white px-2 text-xs text-zinc-900"
                        >
                          <option value="day">Day Shift</option>
                          <option value="evening">Evening Shift</option>
                          <option value="flex">Flexible Shift</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Employee Assignments */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-800">
                    Assigned Employees ({draftAssignments.length})
                  </span>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) addDraftAssignment(e.target.value);
                    }}
                    className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-800"
                  >
                    <option value="">+ Assign Employee...</option>
                    {employees
                      .filter(
                        (emp) => !draftAssignments.some((a) => a.employeeId === emp.id)
                      )
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({podsById.get(emp.podId)?.name})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="mt-2 space-y-2">
                  {draftAssignments.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-zinc-200 p-3 text-zinc-500">
                      No employees assigned yet. Select an employee above.
                    </p>
                  ) : (
                    draftAssignments.map((asg) => {
                      const emp = employeesById.get(asg.employeeId);
                      return (
                        <div
                          key={asg.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2"
                        >
                          <div className="font-medium text-zinc-900">
                            {emp?.name ?? asg.employeeId}{' '}
                            <span className="font-normal text-zinc-500">
                              ({podsById.get(emp?.podId ?? '')?.name})
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {editingBrand.processes.map((p) => {
                              const checked = asg.processIds.includes(p.processId);
                              return (
                                <button
                                  key={p.processId}
                                  type="button"
                                  onClick={() =>
                                    toggleAssignmentProcess(asg.id, p.processId)
                                  }
                                  className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                                    checked
                                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                                      : 'border-zinc-200 text-zinc-500'
                                  }`}
                                >
                                  {p.processId}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() =>
                                setDraftAssignments((prev) =>
                                  prev.filter((a) => a.id !== asg.id)
                                )
                              }
                              className="ml-1 rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4">
              {!isNewBrand ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteBrand(editingBrand.id);
                    setEditingBrand(null);
                  }}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Delete Brand
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBrand(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingBrand.name.trim()}
                  onClick={() => {
                    onSaveBrand(
                      { ...editingBrand, name: editingBrand.name.trim() },
                      draftAssignments.filter((a) => a.processIds.length > 0)
                    );
                    setEditingBrand(null);
                  }}
                  className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
                >
                  Save & Re-validate Roster
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
