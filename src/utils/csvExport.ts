import {
  Assignment,
  Brand,
  Employee,
  MonthlyRoster,
  Pod,
  RosterEntry,
} from '../types/roster';
import { getEntryKey, getMonthDays } from './dateUtils';

const STATUS_CODE: Record<RosterEntry['status'], string> = {
  WORK: 'W',
  WEEKLY_OFF: 'WO',
  PUBLIC_HOLIDAY: 'PH',
  PLANNED_LEAVE: 'LV',
  COMP_OFF: 'CO',
  UNAVAILABLE: 'UA',
};

function escapeCsv(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportRosterToCsv(
  roster: MonthlyRoster,
  employees: Employee[],
  pods: Pod[],
  brands: Brand[],
  assignments: Assignment[]
): void {
  const days = getMonthDays(roster.month);
  const podsById = new Map(pods.map((p) => [p.id, p.name]));
  const brandsById = new Map(brands.map((b) => [b.id, b.name]));

  const headers = [
    'Employee ID',
    'Name',
    'Role',
    'Pod',
    'Assigned Brands',
    ...days.map((d) => d.slice(5)),
    'Work Days',
    'Weekly Offs',
    'Leaves/Holidays',
  ];

  const rows: string[][] = [headers];

  for (const emp of employees) {
    const empAsgs = assignments.filter((a) => a.employeeId === emp.id);
    const brandLabels = empAsgs
      .map((a) => `${brandsById.get(a.brandId) ?? a.brandId} (${a.processIds.join('/')})`)
      .join('; ');

    let workCount = 0;
    let woCount = 0;
    let leaveHolCount = 0;

    const dayCells = days.map((date) => {
      const entry = roster.entries[getEntryKey(emp.id, date)];
      if (!entry) return '';
      if (entry.status === 'WORK') workCount += 1;
      else if (entry.status === 'WEEKLY_OFF') woCount += 1;
      else leaveHolCount += 1;

      const coverNote =
        entry.tempCovers && entry.tempCovers.length > 0
          ? `+${entry.tempCovers.map((c) => brandsById.get(c.brandId) ?? c.brandId).join('/')}`
          : '';
      return `${STATUS_CODE[entry.status]}${coverNote}`;
    });

    rows.push([
      emp.id,
      emp.name,
      emp.role,
      podsById.get(emp.podId) ?? emp.podId,
      brandLabels || 'Float / Escalation',
      ...dayCells,
      String(workCount),
      String(woCount),
      String(leaveHolCount),
    ]);
  }

  const csvContent = rows.map((r) => r.map(escapeCsv).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cadence-roster-${roster.month}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
