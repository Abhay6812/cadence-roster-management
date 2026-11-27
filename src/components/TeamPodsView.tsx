import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Edit3, X, Calendar, Check } from 'lucide-react';
import {
  Assignment,
  Brand,
  Employee,
  EmployeeRole,
  LeaveRecord,
  LeaveType,
  Pod,
  ProcessDefinition,
  PublicHoliday,
  WeeklyOffRule,
} from '../types/roster';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';

interface TeamPodsViewProps {
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
  onSaveEmployee: (emp: Employee) => void;
  onDeleteEmployee: (empId: string) => void;
  onAddHoliday: (holiday: PublicHoliday) => void;
  onDeleteHoliday: (holidayId: string) => void;
  onAddPod: (pod: Pod) => void;
  onUpdatePodLead: (podId: string, leadId: string) => void;
}

export const TeamPodsView: React.FC<TeamPodsViewProps> = ({
  pods,
  processes,
  brands,
  employees,
  assignments,
  holidays,
  onSaveEmployee,
  onDeleteEmployee,
  onAddHoliday,
  onDeleteHoliday,
  onAddPod,
  onUpdatePodLead,
}) => {
  const [subTab, setSubTab] = useState<'employees' | 'pods' | 'holidays'>('employees');
  const [search, setSearch] = useState('');
  const [podFilter, setPodFilter] = useState('ALL');
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [isNewEmp, setIsNewEmp] = useState(false);

  // Leave draft inside modal
  const [leaveStart, setLeaveStart] = useState('2026-12-21');
  const [leaveEnd, setLeaveEnd] = useState('2026-12-21');
  const [leaveType, setLeaveType] = useState<LeaveType>('planned_leave');
  const [leaveReason, setLeaveReason] = useState('');

  // Unavailable date draft
  const [unavailInput, setUnavailInput] = useState('2026-12-22');

  // Holiday draft
  const [holidayDate, setHolidayDate] = useState('2026-12-31');
  const [holidayName, setHolidayName] = useState('');

  // Pod draft
  const [newPodName, setNewPodName] = useState('');
  const [newPodFocus, setNewPodFocus] = useState('');

  const podsById = useMemo(() => new Map(pods.map((p) => [p.id, p])), [pods]);
  const brandsById = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const employeesById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (podFilter !== 'ALL' && e.podId !== podFilter) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q) ||
        e.skills.join(' ').toLowerCase().includes(q)
      );
    });
  }, [employees, podFilter, search]);

  const openNewEmployee = () => {
    setIsNewEmp(true);
    setEditingEmp({
      id: `emp-${Date.now()}`,
      name: '',
      role: 'Specialist',
      podId: pods[0]?.id ?? 'pod-alpha',
      weeklyOffRule: 'rotational',
      preferredOffDay: 0,
      maxBrandsCapacity: 2,
      holidayEligible: true,
      unavailableDates: [],
      plannedLeaves: [],
      skills: ['CS'],
    });
  };

  const openEditEmployee = (emp: Employee) => {
    setIsNewEmp(false);
    setEditingEmp(JSON.parse(JSON.stringify(emp)));
  };

  const addLeaveToDraft = () => {
    if (!editingEmp || !leaveStart || !leaveEnd) return;
    const end = leaveEnd < leaveStart ? leaveStart : leaveEnd;
    const rec: LeaveRecord = {
      id: `lv-${Date.now()}`,
      startDate: leaveStart,
      endDate: end,
      type: leaveType,
      reason: leaveReason.trim() || (leaveType === 'comp_off' ? 'Approved comp-off' : 'Planned leave'),
    };
    setEditingEmp({
      ...editingEmp,
      plannedLeaves: [...editingEmp.plannedLeaves, rec],
    });
    setLeaveReason('');
  };

  const toggleSkill = (pid: string) => {
    if (!editingEmp) return;
    const has = editingEmp.skills.includes(pid);
    setEditingEmp({
      ...editingEmp,
      skills: has
        ? editingEmp.skills.filter((s) => s !== pid)
        : [...editingEmp.skills, pid],
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {(
            [
              { id: 'employees', label: `Employees (${employees.length})` },
              { id: 'pods', label: `Operational Pods (${pods.length})` },
              { id: 'holidays', label: `Public Holidays (${holidays.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'employees' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={podFilter}
              onChange={(e) => setPodFilter(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900"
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
              placeholder="Search name, role, skill..."
              className="h-9 w-48 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={openNewEmployee}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-4 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Employee
            </button>
          </div>
        )}
      </div>

      {subTab === 'employees' && (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                <th className="px-5 py-3 font-medium">Employee</th>
                <th className="px-4 py-3 font-medium">Pod</th>
                <th className="px-4 py-3 font-medium">Weekly Off Policy</th>
                <th className="px-4 py-3 font-medium">Skills</th>
                <th className="px-4 py-3 font-medium">Assigned Accounts</th>
                <th className="px-4 py-3 font-medium">Leaves / Unavailable</th>
                <th className="px-5 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredEmployees.map((emp) => {
                const empAsgs = assignments.filter((a) => a.employeeId === emp.id);
                return (
                  <tr key={emp.id} className="hover:bg-zinc-50/70">
                    <td className="px-5 py-3 align-top">
                      <div className="font-semibold text-zinc-950">{emp.name}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {emp.role} · Cap {emp.maxBrandsCapacity} brands
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-zinc-700 whitespace-nowrap">
                      {podsById.get(emp.podId)?.name ?? emp.podId}
                    </td>
                    <td className="px-4 py-3 align-top text-zinc-700 whitespace-nowrap">
                      {emp.weeklyOffRule === 'fixed' && emp.fixedOffDay !== undefined
                        ? `Fixed · ${DAY_NAMES_FULL[emp.fixedOffDay]}`
                        : `Rotational${
                            emp.preferredOffDay !== undefined
                              ? ` · Pref ${DAY_NAMES_SHORT[emp.preferredOffDay]}`
                              : ''
                          }`}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-zinc-700">
                      {emp.skills.join(', ')}
                    </td>
                    <td className="px-4 py-3 align-top text-zinc-700">
                      {empAsgs.length === 0 ? (
                        <span className="text-zinc-400">Pod Float / Escalation</span>
                      ) : (
                        empAsgs
                          .map(
                            (a) =>
                              `${brandsById.get(a.brandId)?.name ?? a.brandId} (${a.processIds.join(
                                '/'
                              )})`
                          )
                          .join(', ')
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {emp.plannedLeaves.length === 0 &&
                      emp.unavailableDates.length === 0 ? (
                        <span className="text-zinc-400">Fully available</span>
                      ) : (
                        <div className="space-y-0.5 text-[11px] text-amber-800">
                          {emp.plannedLeaves.map((lv) => (
                            <div key={lv.id} className="font-mono">
                              {lv.startDate === lv.endDate
                                ? lv.startDate
                                : `${lv.startDate} → ${lv.endDate}`}{' '}
                              ({lv.type === 'comp_off' ? 'CO' : 'LV'})
                            </div>
                          ))}
                          {emp.unavailableDates.map((d) => (
                            <div key={d} className="font-mono">
                              {d} (UA)
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditEmployee(emp)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'pods' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pods.map((pod) => {
              const podEmps = employees.filter((e) => e.podId === pod.id);
              const podBrands = brands.filter((b) => b.podId === pod.id);
              return (
                <div
                  key={pod.id}
                  className="rounded-xl border border-zinc-200 bg-white p-5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-950">{pod.name}</h3>
                      <p className="mt-0.5 text-xs text-zinc-500">{pod.focus}</p>
                    </div>
                    <div className="font-mono text-xs text-zinc-600 tabular-nums">
                      {podEmps.length} staff · {podBrands.length} brands
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs">
                    <span className="text-zinc-500">Pod Lead</span>
                    <select
                      value={pod.leadId}
                      onChange={(e) => onUpdatePodLead(pod.id, e.target.value)}
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900"
                    >
                      {employees.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Pod */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-xs">
            <span className="font-medium text-zinc-800">Add Operational Pod:</span>
            <input
              type="text"
              value={newPodName}
              onChange={(e) => setNewPodName(e.target.value)}
              placeholder="Pod name (e.g. Pod Epsilon)"
              className="h-9 w-48 rounded-lg border border-zinc-200 px-3"
            />
            <input
              type="text"
              value={newPodFocus}
              onChange={(e) => setNewPodFocus(e.target.value)}
              placeholder="Vertical focus"
              className="h-9 flex-1 min-w-48 rounded-lg border border-zinc-200 px-3"
            />
            <button
              type="button"
              disabled={!newPodName.trim()}
              onClick={() => {
                onAddPod({
                  id: `pod-${Date.now()}`,
                  name: newPodName.trim(),
                  focus: newPodFocus.trim() || 'D2C Operations',
                  leadId: employees[0]?.id ?? 'emp-1',
                });
                setNewPodName('');
                setNewPodFocus('');
              }}
              className="h-9 rounded-lg bg-zinc-950 px-4 font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
            >
              Create Pod
            </button>
          </div>
        </div>
      )}

      {subTab === 'holidays' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-xs">
            <Calendar className="h-4 w-4 text-zinc-500" />
            <span className="font-medium text-zinc-800">Add Public Holiday:</span>
            <input
              type="date"
              value={holidayDate}
              onChange={(e) => setHolidayDate(e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 px-3 font-mono"
            />
            <input
              type="text"
              value={holidayName}
              onChange={(e) => setHolidayName(e.target.value)}
              placeholder="Holiday name (e.g. New Year's Eve)"
              className="h-9 flex-1 min-w-48 rounded-lg border border-zinc-200 px-3"
            />
            <button
              type="button"
              disabled={!holidayDate || !holidayName.trim()}
              onClick={() => {
                onAddHoliday({
                  id: `hol-${Date.now()}`,
                  date: holidayDate,
                  name: holidayName.trim(),
                });
                setHolidayName('');
              }}
              className="h-9 rounded-lg bg-zinc-950 px-4 font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
            >
              Add Holiday
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Holiday Name</th>
                  <th className="px-4 py-3 font-medium">Impact Rule</th>
                  <th className="px-5 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {holidays
                  .slice()
                  .sort((a, b) => a.date.localeCompare(b.date))
                  .map((h) => (
                    <tr key={h.id}>
                      <td className="px-5 py-3 font-mono font-medium text-zinc-900">
                        {h.date}
                      </td>
                      <td className="px-4 py-3 text-zinc-800">{h.name}</td>
                      <td className="px-4 py-3 text-zinc-500">
                        365-day brands remain open; Holiday-exempt brands close
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteHoliday(h.id)}
                          className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Employee Edit / Add Modal */}
      {editingEmp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 p-4"
          onClick={() => setEditingEmp(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <h3 className="text-sm font-semibold text-zinc-950">
                {isNewEmp ? 'Add Employee' : `Manage ${editingEmp.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 px-6 py-5 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-zinc-700">Full Name</label>
                  <input
                    type="text"
                    value={editingEmp.name}
                    onChange={(e) =>
                      setEditingEmp({ ...editingEmp, name: e.target.value })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 text-zinc-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700">Pod</label>
                  <select
                    value={editingEmp.podId}
                    onChange={(e) =>
                      setEditingEmp({ ...editingEmp, podId: e.target.value })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3"
                  >
                    {pods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700">Role</label>
                  <select
                    value={editingEmp.role}
                    onChange={(e) =>
                      setEditingEmp({
                        ...editingEmp,
                        role: e.target.value as EmployeeRole,
                      })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3"
                  >
                    <option value="Specialist">Specialist</option>
                    <option value="Senior Specialist">Senior Specialist</option>
                    <option value="Pod Lead">Pod Lead</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block font-medium text-zinc-700">
                    Weekly Off Rule
                  </label>
                  <select
                    value={editingEmp.weeklyOffRule}
                    onChange={(e) =>
                      setEditingEmp({
                        ...editingEmp,
                        weeklyOffRule: e.target.value as WeeklyOffRule,
                      })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3"
                  >
                    <option value="fixed">Fixed Weekday Off</option>
                    <option value="rotational">Rotational (1/week)</option>
                  </select>
                </div>
                {editingEmp.weeklyOffRule === 'fixed' ? (
                  <div>
                    <label className="block font-medium text-zinc-700">
                      Fixed Off Day
                    </label>
                    <select
                      value={editingEmp.fixedOffDay ?? 0}
                      onChange={(e) =>
                        setEditingEmp({
                          ...editingEmp,
                          fixedOffDay: Number(e.target.value),
                        })
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3"
                    >
                      {DAY_NAMES_FULL.map((dn, idx) => (
                        <option key={dn} value={idx}>
                          {dn}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block font-medium text-zinc-700">
                      Preferred Off Day (Soft)
                    </label>
                    <select
                      value={editingEmp.preferredOffDay ?? 0}
                      onChange={(e) =>
                        setEditingEmp({
                          ...editingEmp,
                          preferredOffDay: Number(e.target.value),
                        })
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3"
                    >
                      {DAY_NAMES_FULL.map((dn, idx) => (
                        <option key={dn} value={idx}>
                          {dn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block font-medium text-zinc-700">
                    Max Brands / Day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={editingEmp.maxBrandsCapacity}
                    onChange={(e) =>
                      setEditingEmp({
                        ...editingEmp,
                        maxBrandsCapacity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 px-3 font-mono"
                  />
                </div>
              </div>

              {/* Process Skills */}
              <div>
                <span className="font-medium text-zinc-700">Trained Processes</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {processes.map((p) => {
                    const active = editingEmp.skills.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleSkill(p.id)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-zinc-200 text-zinc-500'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        {p.code}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Planned Leaves & Comp-Offs */}
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="font-medium text-zinc-800">
                  Planned Leaves & Approved Comp-Offs
                </div>
                <div className="mt-2 space-y-1.5">
                  {editingEmp.plannedLeaves.map((lv) => (
                    <div
                      key={lv.id}
                      className="flex items-center justify-between rounded border border-zinc-200 bg-white px-3 py-1.5"
                    >
                      <div>
                        <span className="font-mono font-medium text-zinc-900">
                          {lv.startDate} → {lv.endDate}
                        </span>
                        <span className="ml-2 text-zinc-600">
                          {lv.type === 'comp_off' ? 'Comp-Off' : 'Planned Leave'} ·{' '}
                          {lv.reason}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingEmp({
                            ...editingEmp,
                            plannedLeaves: editingEmp.plannedLeaves.filter(
                              (x) => x.id !== lv.id
                            ),
                          })
                        }
                        className="text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={leaveStart}
                    onChange={(e) => setLeaveStart(e.target.value)}
                    className="h-8 rounded border border-zinc-200 bg-white px-2 font-mono"
                  />
                  <input
                    type="date"
                    value={leaveEnd}
                    onChange={(e) => setLeaveEnd(e.target.value)}
                    className="h-8 rounded border border-zinc-200 bg-white px-2 font-mono"
                  />
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                    className="h-8 rounded border border-zinc-200 bg-white px-2"
                  >
                    <option value="planned_leave">Planned Leave</option>
                    <option value="comp_off">Comp-Off</option>
                  </select>
                  <input
                    type="text"
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="Reason"
                    className="h-8 flex-1 min-w-32 rounded border border-zinc-200 bg-white px-2"
                  />
                  <button
                    type="button"
                    onClick={addLeaveToDraft}
                    className="h-8 rounded border border-zinc-300 bg-white px-3 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    Add Leave
                  </button>
                </div>
              </div>

              {/* Single Unavailability Dates */}
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="font-medium text-zinc-800">
                  Specific Unavailable Dates
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {editingEmp.unavailableDates.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 font-mono text-zinc-800"
                    >
                      {d}
                      <button
                        type="button"
                        onClick={() =>
                          setEditingEmp({
                            ...editingEmp,
                            unavailableDates: editingEmp.unavailableDates.filter(
                              (x) => x !== d
                            ),
                          })
                        }
                        className="text-zinc-400 hover:text-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="date"
                    value={unavailInput}
                    onChange={(e) => setUnavailInput(e.target.value)}
                    className="h-8 rounded border border-zinc-200 bg-white px-2 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        unavailInput &&
                        !editingEmp.unavailableDates.includes(unavailInput)
                      ) {
                        setEditingEmp({
                          ...editingEmp,
                          unavailableDates: [
                            ...editingEmp.unavailableDates,
                            unavailInput,
                          ],
                        });
                      }
                    }}
                    className="h-8 rounded border border-zinc-300 bg-white px-3 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    Mark Unavailable
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4">
              {!isNewEmp ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteEmployee(editingEmp.id);
                    setEditingEmp(null);
                  }}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Remove Employee
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingEmp.name.trim()}
                  onClick={() => {
                    onSaveEmployee({
                      ...editingEmp,
                      name: editingEmp.name.trim(),
                    });
                    setEditingEmp(null);
                  }}
                  className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
                >
                  Save & Evaluate Impact
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
