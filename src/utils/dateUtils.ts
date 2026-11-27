import { OperatingCalendarRule, PublicHoliday } from '../types/roster';

export const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const DAY_NAMES_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const CALENDAR_RULE_LABELS: Record<OperatingCalendarRule, string> = {
  '365_days': '365-day ops (incl. Sun & Holidays)',
  daily_except_holidays: 'Daily except Public Holidays',
  no_sundays_no_holidays: 'Mon–Sat (Sun & Holidays off)',
  weekdays_only: 'Mon–Fri (Weekends & Holidays off)',
};

export const CALENDAR_RULE_SHORT: Record<OperatingCalendarRule, string> = {
  '365_days': '365d',
  daily_except_holidays: '7d - PH',
  no_sundays_no_holidays: 'Mon–Sat',
  weekdays_only: 'Mon–Fri',
};

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function getMonthDays(month: string): string[] {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const m = Number(monthStr); // 1-12
  const daysInMonth = new Date(year, m, 0).getDate();
  const result: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    result.push(`${year}-${pad2(m)}-${pad2(d)}`);
  }
  return result;
}

export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay(); // 0=Sun..6=Sat
}

export function getDayNumber(dateStr: string): number {
  return Number(dateStr.split('-')[2]);
}

export function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function isDateInRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end;
}

export function isProcessOperatingOnDate(
  rule: OperatingCalendarRule,
  dateStr: string,
  holidays: PublicHoliday[]
): boolean {
  const dow = getDayOfWeek(dateStr);
  const isHoliday = holidays.some((h) => h.date === dateStr);

  switch (rule) {
    case '365_days':
      return true;
    case 'daily_except_holidays':
      return !isHoliday;
    case 'no_sundays_no_holidays':
      return dow !== 0 && !isHoliday;
    case 'weekdays_only':
      return dow !== 0 && dow !== 6 && !isHoliday;
    default:
      return true;
  }
}

export function getEntryKey(employeeId: string, date: string): string {
  return `${employeeId}::${date}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}
