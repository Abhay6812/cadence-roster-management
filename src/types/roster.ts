export type OperatingCalendarRule =
  | '365_days'
  | 'daily_except_holidays'
  | 'no_sundays_no_holidays'
  | 'weekdays_only';

export type ShiftWindow = 'day' | 'evening' | 'flex';

export type WeeklyOffRule = 'fixed' | 'rotational';

export type LeaveType = 'planned_leave' | 'comp_off';

export type EmployeeRole = 'Pod Lead' | 'Senior Specialist' | 'Specialist';

export type RosterDayStatus =
  | 'WORK'
  | 'WEEKLY_OFF'
  | 'PUBLIC_HOLIDAY'
  | 'PLANNED_LEAVE'
  | 'COMP_OFF'
  | 'UNAVAILABLE';

export interface ProcessDefinition {
  id: string;
  code: string;
  name: string;
  defaultShift: ShiftWindow;
}

export interface Pod {
  id: string;
  name: string;
  leadId: string;
  focus: string;
}

export interface BrandProcessConfig {
  processId: string;
  calendarRule: OperatingCalendarRule;
  minStaff: number;
  dayOfWeekMinStaff?: Partial<Record<number, number>>; // 0=Sun..6=Sat
  shiftWindow: ShiftWindow;
}

export interface Brand {
  id: string;
  name: string;
  podId: string;
  category: string;
  processes: BrandProcessConfig[];
}

export interface LeaveRecord {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  type: LeaveType;
  reason: string;
}

export interface Employee {
  id: string;
  name: string;
  role: EmployeeRole;
  podId: string;
  weeklyOffRule: WeeklyOffRule;
  fixedOffDay?: number;      // 0=Sun..6=Sat
  preferredOffDay?: number;  // 0=Sun..6=Sat
  maxBrandsCapacity: number;
  holidayEligible: boolean;
  unavailableDates: string[]; // YYYY-MM-DD
  plannedLeaves: LeaveRecord[];
  skills: string[]; // process IDs this employee is trained for
}

export interface Assignment {
  id: string;
  employeeId: string;
  brandId: string;
  processIds: string[];
  isPrimary: boolean;
}

export interface PublicHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
}

export interface CoveringAllocation {
  brandId: string;
  processIds: string[];
  isTemporaryCover?: boolean;
}

export interface RosterEntry {
  date: string; // YYYY-MM-DD
  employeeId: string;
  status: RosterDayStatus;
  /**
   * Optional explicit allocations for this day (used when temporary backup cover
   * is added or when partial processes are overridden). Base assignments always
   * apply when status === 'WORK' unless excluded.
   */
  tempCovers?: CoveringAllocation[];
  locked?: boolean;
  note?: string;
}

export type ConflictSeverity = 'critical' | 'warning';

export type ConflictType =
  | 'NO_COVERAGE'
  | 'UNDERSTAFFED'
  | 'LEAVE_CONFLICT'
  | 'CROSS_BRAND_GAP'
  | 'INCOMPATIBLE_SHIFT'
  | 'PREFERENCE_VIOLATION'
  | 'CONSECUTIVE_DAYS';

export interface BackupRecommendation {
  employeeId: string;
  employeeName: string;
  podName: string;
  score: number;
  actionType: 'ASSIGN_TEMP_COVER' | 'SWAP_WEEKLY_OFF';
  reason: string;
}

export interface RosterConflict {
  id: string;
  severity: ConflictSeverity;
  type: ConflictType;
  date: string;
  brandId?: string;
  processId?: string;
  employeeId?: string;
  affectedBrandIds?: string[];
  title: string;
  description: string;
  recommendations: BackupRecommendation[];
}

export interface ProcessCoverageCell {
  date: string;
  brandId: string;
  processId: string;
  required: number;
  actual: number;
  isOperating: boolean;
  assignedEmployeeIds: string[];
  workingEmployeeIds: string[];
  tempCoverEmployeeIds: string[];
  status: 'off_day' | 'covered' | 'understaffed' | 'uncovered';
}

export interface RosterSummary {
  totalOperatingSlots: number;
  coveredSlots: number;
  coverageRate: number;
  criticalConflicts: number;
  warningConflicts: number;
  uncoveredBrandDays: number;
  understaffedBrandDays: number;
  singleResourceBrandsCount: number;
  singleResourceCoverageRate: number;
  multiEmployeeBrandsCount: number;
  multiEmployeeCoverageRate: number;
  hardConstraintPassRate: number;
  preferenceHonorRate: number;
  fairnessStreakComplianceRate: number;
  avgWeeklyOffsPerEmployee: number;
  maxConsecutiveStreak: number;
  solveTimeMs: number;
}

export interface MonthlyRoster {
  month: string; // YYYY-MM
  generatedAt: string;
  entries: Record<string, RosterEntry>; // key: `${employeeId}::${date}`
  conflicts: RosterConflict[];
  summary: RosterSummary;
  status: 'draft' | 'published';
}

export type RosterViewMode =
  | 'company'
  | 'pod'
  | 'brand'
  | 'process'
  | 'employee';

export type WorkspaceTab =
  | 'roster'
  | 'conflicts'
  | 'brands'
  | 'team'
  | 'templates3d'
  | 'audit';

export type RosterAuditActionType =
  | 'CELL_EDIT'
  | 'BACKUP_COVER'
  | 'RULE_UPDATE'
  | 'STAFF_UPDATE'
  | 'REGENERATE'
  | 'PUBLISH_TOGGLE';

export interface AuditMetricSnapshot {
  coverageRate: number;
  hardConstraintPassRate: number;
  criticalConflicts: number;
  preferenceHonorRate: number;
}

export interface RosterAuditEntry {
  id: string;
  month: string;
  timestamp: string;
  actor: string;
  actionType: RosterAuditActionType;
  targetLabel: string;
  summary: string;
  before: AuditMetricSnapshot;
  after: AuditMetricSnapshot;
}

export interface ChangeImpactReport {
  id: string;
  title: string;
  summary: string;
  timestamp: string;
  previousCriticalCount: number;
  newCriticalCount: number;
  newlyIntroducedConflicts: RosterConflict[];
  resolvedConflictsCount: number;
  resilienceNotes: string[];
}
