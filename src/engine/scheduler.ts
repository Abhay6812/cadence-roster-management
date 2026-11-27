import {
  Assignment,
  BackupRecommendation,
  Brand,
  BrandProcessConfig,
  ChangeImpactReport,
  Employee,
  MonthlyRoster,
  Pod,
  ProcessCoverageCell,
  ProcessDefinition,
  PublicHoliday,
  RosterConflict,
  RosterDayStatus,
  RosterEntry,
  RosterSummary,
  ShiftWindow,
} from '../types/roster';
import {
  DAY_NAMES_SHORT,
  formatShortDate,
  getDayOfWeek,
  getEntryKey,
  getMonthDays,
  isDateInRange,
  isProcessOperatingOnDate,
} from '../utils/dateUtils';

export interface SchedulerContext {
  month: string;
  pods: Pod[];
  processes: ProcessDefinition[];
  brands: Brand[];
  employees: Employee[];
  assignments: Assignment[];
  holidays: PublicHoliday[];
}

export function getRequiredStaffForDate(
  procConfig: BrandProcessConfig,
  date: string,
  holidays: PublicHoliday[]
): { isOperating: boolean; required: number } {
  const isOperating = isProcessOperatingOnDate(procConfig.calendarRule, date, holidays);
  if (!isOperating) {
    return { isOperating: false, required: 0 };
  }
  const dow = getDayOfWeek(date);
  const override = procConfig.dayOfWeekMinStaff?.[dow];
  return {
    isOperating: true,
    required: override !== undefined ? override : procConfig.minStaff,
  };
}

export function getEmployeeHardLeaveStatus(
  emp: Employee,
  date: string
): RosterDayStatus | null {
  for (const leave of emp.plannedLeaves) {
    if (isDateInRange(date, leave.startDate, leave.endDate)) {
      return leave.type === 'comp_off' ? 'COMP_OFF' : 'PLANNED_LEAVE';
    }
  }
  if (emp.unavailableDates.includes(date)) {
    return 'UNAVAILABLE';
  }
  return null;
}

export function getEmployeeDailyAllocations(
  empId: string,
  entry: RosterEntry | undefined,
  assignments: Assignment[]
): { brandId: string; processIds: string[]; isTemporaryCover: boolean }[] {
  if (!entry || entry.status !== 'WORK') return [];

  const result: { brandId: string; processIds: string[]; isTemporaryCover: boolean }[] = [];
  const baseAssignments = assignments.filter((a) => a.employeeId === empId);

  for (const base of baseAssignments) {
    result.push({
      brandId: base.brandId,
      processIds: base.processIds,
      isTemporaryCover: false,
    });
  }

  if (entry.tempCovers && entry.tempCovers.length > 0) {
    for (const tc of entry.tempCovers) {
      const existing = result.find((r) => r.brandId === tc.brandId);
      if (existing) {
        const merged = Array.from(new Set([...existing.processIds, ...tc.processIds]));
        existing.processIds = merged;
      } else {
        result.push({
          brandId: tc.brandId,
          processIds: tc.processIds,
          isTemporaryCover: true,
        });
      }
    }
  }

  return result;
}

function getShiftWindowsForEmployeeOnDay(
  empId: string,
  entry: RosterEntry | undefined,
  assignments: Assignment[],
  brandsById: Map<string, Brand>
): Set<ShiftWindow> {
  const windows = new Set<ShiftWindow>();
  const allocs = getEmployeeDailyAllocations(empId, entry, assignments);
  for (const alloc of allocs) {
    const brand = brandsById.get(alloc.brandId);
    if (!brand) continue;
    for (const pid of alloc.processIds) {
      const proc = brand.processes.find((p) => p.processId === pid);
      if (proc && proc.shiftWindow !== 'flex') {
        windows.add(proc.shiftWindow);
      }
    }
  }
  return windows;
}

export function evaluateCoverageGrid(
  month: string,
  entries: Record<string, RosterEntry>,
  ctx: Omit<SchedulerContext, 'month'>
): Record<string, ProcessCoverageCell> {
  const days = getMonthDays(month);
  const grid: Record<string, ProcessCoverageCell> = {};

  for (const brand of ctx.brands) {
    for (const procCfg of brand.processes) {
      const baseAssigned = ctx.assignments
        .filter(
          (a) =>
            a.brandId === brand.id && a.processIds.includes(procCfg.processId)
        )
        .map((a) => a.employeeId);

      for (const date of days) {
        const { isOperating, required } = getRequiredStaffForDate(
          procCfg,
          date,
          ctx.holidays
        );

        const workingIds: string[] = [];
        const tempCoverIds: string[] = [];

        for (const emp of ctx.employees) {
          const entry = entries[getEntryKey(emp.id, date)];
          if (!entry || entry.status !== 'WORK') continue;

          const isBaseWorking = baseAssigned.includes(emp.id);
          const isTempWorking = entry.tempCovers?.some(
            (tc) =>
              tc.brandId === brand.id &&
              tc.processIds.includes(procCfg.processId)
          );

          if (isBaseWorking || isTempWorking) {
            workingIds.push(emp.id);
            if (!isBaseWorking && isTempWorking) {
              tempCoverIds.push(emp.id);
            }
          }
        }

        const actual = workingIds.length;
        let status: ProcessCoverageCell['status'] = 'off_day';
        if (isOperating) {
          if (actual === 0) status = 'uncovered';
          else if (actual < required) status = 'understaffed';
          else status = 'covered';
        }

        grid[`${brand.id}::${procCfg.processId}::${date}`] = {
          date,
          brandId: brand.id,
          processId: procCfg.processId,
          required,
          actual,
          isOperating,
          assignedEmployeeIds: baseAssigned,
          workingEmployeeIds: workingIds,
          tempCoverEmployeeIds: tempCoverIds,
          status,
        };
      }
    }
  }

  return grid;
}

function findBackupRecommendations(
  date: string,
  brandId: string,
  processId: string,
  entries: Record<string, RosterEntry>,
  ctx: Omit<SchedulerContext, 'month'>
): BackupRecommendation[] {
  const targetBrand = ctx.brands.find((b) => b.id === brandId);
  if (!targetBrand) return [];

  const targetProcCfg = targetBrand.processes.find((p) => p.processId === processId);
  const targetShift = targetProcCfg?.shiftWindow ?? 'flex';
  const brandsById = new Map(ctx.brands.map((b) => [b.id, b]));
  const podsById = new Map(ctx.pods.map((p) => [p.id, p]));

  const candidates: BackupRecommendation[] = [];

  for (const emp of ctx.employees) {
    // Skip employees on hard leave/unavailability
    if (getEmployeeHardLeaveStatus(emp, date) !== null) continue;

    const entry = entries[getEntryKey(emp.id, date)];
    if (!entry) continue;

    // Check if already covering this brand+process
    const allocs = getEmployeeDailyAllocations(emp.id, entry, ctx.assignments);
    const alreadyCovering = allocs.some(
      (a) => a.brandId === brandId && a.processIds.includes(processId)
    );
    if (alreadyCovering) continue;

    // Check shift compatibility if currently working
    if (entry.status === 'WORK' && targetShift !== 'flex') {
      const windows = getShiftWindowsForEmployeeOnDay(
        emp.id,
        entry,
        ctx.assignments,
        brandsById
      );
      if (windows.size > 0 && !windows.has(targetShift)) {
        continue; // incompatible shift window
      }
    }

    const activeBrandsCount = allocs.length;
    const hasSpareCapacity =
      entry.status === 'WORK' && activeBrandsCount < emp.maxBrandsCapacity;
    const isOff =
      entry.status === 'WEEKLY_OFF' || entry.status === 'PUBLIC_HOLIDAY';

    if (entry.status === 'WORK' && !hasSpareCapacity && emp.role !== 'Pod Lead') {
      // Allow overloaded backup only if desperate, with lower score
    }

    let score = 0;
    const reasons: string[] = [];
    const pod = podsById.get(emp.podId);

    if (emp.podId === targetBrand.podId) {
      score += 35;
      reasons.push(`Same pod (${pod?.name ?? 'Pod'})`);
    } else {
      reasons.push(pod?.name ?? 'Cross-pod');
    }

    if (emp.skills.includes(processId)) {
      score += 30;
      reasons.push(`Trained in ${processId}`);
    }

    if (entry.status === 'WORK' && hasSpareCapacity) {
      score += 25;
      reasons.push(`Working (${activeBrandsCount}/${emp.maxBrandsCapacity} brands)`);
    } else if (isOff) {
      score += 15;
      reasons.push(
        entry.status === 'PUBLIC_HOLIDAY'
          ? 'On Public Holiday (comp-off swap)'
          : 'On Weekly Off (can swap off day)'
      );
    } else {
      score -= 10;
      reasons.push(`At capacity (${activeBrandsCount}/${emp.maxBrandsCapacity} brands)`);
    }

    if (emp.role === 'Pod Lead') {
      score += 12;
      reasons.push('Pod Lead escalation');
    } else if (emp.role === 'Senior Specialist') {
      score += 6;
    }

    candidates.push({
      employeeId: emp.id,
      employeeName: emp.name,
      podName: pod?.name ?? '',
      score,
      actionType: isOff ? 'SWAP_WEEKLY_OFF' : 'ASSIGN_TEMP_COVER',
      reason: reasons.join(' · '),
    });
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 3);
}

export function validateRoster(
  month: string,
  entries: Record<string, RosterEntry>,
  ctx: Omit<SchedulerContext, 'month'>,
  solveTimeMs = 0
): { conflicts: RosterConflict[]; summary: RosterSummary; coverageGrid: Record<string, ProcessCoverageCell> } {
  const startPerf = typeof performance !== 'undefined' ? performance.now() : 0;
  const days = getMonthDays(month);
  const coverageGrid = evaluateCoverageGrid(month, entries, ctx);
  const conflicts: RosterConflict[] = [];

  const brandsById = new Map(ctx.brands.map((b) => [b.id, b]));
  const processesById = new Map(ctx.processes.map((p) => [p.id, p]));
  const employeesById = new Map(ctx.employees.map((e) => [e.id, e]));

  // Classify brands into single-resource vs multi-employee
  const brandAssigneeSets = new Map<string, Set<string>>();
  for (const b of ctx.brands) brandAssigneeSets.set(b.id, new Set());
  for (const a of ctx.assignments) {
    brandAssigneeSets.get(a.brandId)?.add(a.employeeId);
  }
  const singleResourceBrandIds = new Set<string>();
  const multiEmployeeBrandIds = new Set<string>();
  for (const [bid, set] of brandAssigneeSets.entries()) {
    if (set.size <= 1) singleResourceBrandIds.add(bid);
    else multiEmployeeBrandIds.add(bid);
  }

  let totalOperatingSlots = 0;
  let coveredSlots = 0;
  let singleResourceOperatingSlots = 0;
  let singleResourceCoveredSlots = 0;
  let multiEmployeeOperatingSlots = 0;
  let multiEmployeeCoveredSlots = 0;
  let uncoveredBrandDays = 0;
  let understaffedBrandDays = 0;

  // Track which employee absences caused multi-brand gaps per day
  const employeeGapBrands = new Map<string, Set<string>>();

  // 1. Brand & Process coverage conflicts
  for (const cell of Object.values(coverageGrid)) {
    if (!cell.isOperating) continue;
    totalOperatingSlots += 1;
    const isMulti = multiEmployeeBrandIds.has(cell.brandId);
    if (isMulti) multiEmployeeOperatingSlots += 1;
    else singleResourceOperatingSlots += 1;

    if (cell.status === 'covered') {
      coveredSlots += 1;
      if (isMulti) multiEmployeeCoveredSlots += 1;
      else singleResourceCoveredSlots += 1;
      continue;
    }

    const brand = brandsById.get(cell.brandId);
    const proc = processesById.get(cell.processId);
    const brandName = brand?.name ?? cell.brandId;
    const procCode = proc?.code ?? cell.processId;

    // Identify why assigned employees aren't covering
    const absenceReasons: string[] = [];
    for (const empId of cell.assignedEmployeeIds) {
      const emp = employeesById.get(empId);
      const entry = entries[getEntryKey(empId, cell.date)];
      if (emp && entry && entry.status !== 'WORK') {
        absenceReasons.push(`${emp.name} (${entry.status.replace('_', ' ').toLowerCase()})`);
        const mapKey = `${empId}::${cell.date}`;
        if (!employeeGapBrands.has(mapKey)) {
          employeeGapBrands.set(mapKey, new Set());
        }
        employeeGapBrands.get(mapKey)!.add(cell.brandId);
      }
    }

    const recommendations = findBackupRecommendations(
      cell.date,
      cell.brandId,
      cell.processId,
      entries,
      ctx
    );

    if (cell.status === 'uncovered') {
      uncoveredBrandDays += 1;
      const isSingleResource = cell.assignedEmployeeIds.length <= 1;
      conflicts.push({
        id: `cov::${cell.brandId}::${cell.processId}::${cell.date}`,
        severity: 'critical',
        type: 'NO_COVERAGE',
        date: cell.date,
        brandId: cell.brandId,
        processId: cell.processId,
        title: `No coverage for ${brandName} (${procCode})`,
        description:
          cell.assignedEmployeeIds.length === 0
            ? `${brandName} ${procCode} requires ${cell.required} staff on ${formatShortDate(cell.date)}, but no employees are assigned.`
            : `${brandName} ${procCode} requires ${cell.required} staff on ${formatShortDate(cell.date)} (0/${cell.required}). ${
                isSingleResource ? 'Single-resource account: ' : ''
              }${absenceReasons.join(', ') || 'Assigned staff unavailable'}.`,
        recommendations,
      });
    } else if (cell.status === 'understaffed') {
      understaffedBrandDays += 1;
      conflicts.push({
        id: `under::${cell.brandId}::${cell.processId}::${cell.date}`,
        severity: 'critical',
        type: 'UNDERSTAFFED',
        date: cell.date,
        brandId: cell.brandId,
        processId: cell.processId,
        title: `Understaffed: ${brandName} ${procCode} (${cell.actual}/${cell.required})`,
        description: `${brandName} ${procCode} requires ${cell.required} staff on ${formatShortDate(cell.date)}, but only ${cell.actual} working. Off: ${absenceReasons.join(', ') || 'capacity shortfall'}.`,
        recommendations,
      });
    }
  }

  // 2. Cross-brand ripple impact detection
  for (const [key, brandSet] of employeeGapBrands.entries()) {
    if (brandSet.size >= 2) {
      const [empId, date] = key.split('::');
      const emp = employeesById.get(empId);
      const entry = entries[key];
      const brandNames = Array.from(brandSet).map(
        (bid) => brandsById.get(bid)?.name ?? bid
      );
      conflicts.push({
        id: `cross::${empId}::${date}`,
        severity: 'critical',
        type: 'CROSS_BRAND_GAP',
        date,
        employeeId: empId,
        affectedBrandIds: Array.from(brandSet),
        title: `Multi-brand impact: ${emp?.name ?? empId} (${brandSet.size} brands)`,
        description: `${emp?.name ?? empId} is ${entry?.status.replace('_', ' ').toLowerCase() ?? 'off'} on ${formatShortDate(date)}, leaving ${brandNames.join(' and ')} simultaneously uncovered.`,
        recommendations: [],
      });
    }
  }

  // 3. Employee-level conflicts (Leave violations, Incompatible shifts, Consecutive streaks, Preferences)
  let totalPreferredOffOpportunities = 0;
  let honoredPreferredOffs = 0;
  let totalWeeklyOffs = 0;
  let employeesWithinStreakLimit = 0;
  let maxConsecutiveStreak = 0;
  let employeeCriticalChecksFailed = 0;

  for (const emp of ctx.employees) {
    let consecutiveWorkDays = 0;
    let empMaxStreak = 0;

    for (const date of days) {
      const entry = entries[getEntryKey(emp.id, date)];
      if (!entry) continue;

      if (entry.status === 'WEEKLY_OFF') {
        totalWeeklyOffs += 1;
      }

      const dow = getDayOfWeek(date);
      if (emp.weeklyOffRule === 'rotational' && emp.preferredOffDay !== undefined && dow === emp.preferredOffDay) {
        totalPreferredOffOpportunities += 1;
        if (entry.status !== 'WORK') {
          honoredPreferredOffs += 1;
        }
      }

      const hardStatus = getEmployeeHardLeaveStatus(emp, date);
      if (entry.status === 'WORK' && hardStatus !== null) {
        employeeCriticalChecksFailed += 1;
        conflicts.push({
          id: `leave::${emp.id}::${date}`,
          severity: 'critical',
          type: 'LEAVE_CONFLICT',
          date,
          employeeId: emp.id,
          title: `Leave conflict: ${emp.name}`,
          description: `${emp.name} is scheduled to work on ${formatShortDate(date)} despite an approved ${hardStatus.replace('_', ' ').toLowerCase()}.`,
          recommendations: [],
        });
      }

      if (entry.status === 'WORK') {
        consecutiveWorkDays += 1;
        if (consecutiveWorkDays > empMaxStreak) empMaxStreak = consecutiveWorkDays;

        // Incompatible shift windows check
        const windows = getShiftWindowsForEmployeeOnDay(
          emp.id,
          entry,
          ctx.assignments,
          brandsById
        );
        if (windows.has('day') && windows.has('evening')) {
          employeeCriticalChecksFailed += 1;
          conflicts.push({
            id: `shift::${emp.id}::${date}`,
            severity: 'critical',
            type: 'INCOMPATIBLE_SHIFT',
            date,
            employeeId: emp.id,
            title: `Incompatible shifts: ${emp.name}`,
            description: `${emp.name} is assigned to both Day and Evening shift processes on ${formatShortDate(date)}.`,
            recommendations: [],
          });
        }

        // Preferred off day overridden
        if (
          emp.weeklyOffRule === 'rotational' &&
          emp.preferredOffDay !== undefined &&
          dow === emp.preferredOffDay
        ) {
          // Only warn if they actually had an operating assignment requiring them
          const hasOperating = getEmployeeDailyAllocations(emp.id, entry, ctx.assignments).some(
            (alloc) => {
              const b = brandsById.get(alloc.brandId);
              return alloc.processIds.some((pid) => {
                const pc = b?.processes.find((p) => p.processId === pid);
                return pc ? getRequiredStaffForDate(pc, date, ctx.holidays).isOperating : false;
              });
            }
          );
          if (hasOperating) {
            conflicts.push({
              id: `pref::${emp.id}::${date}`,
              severity: 'warning',
              type: 'PREFERENCE_VIOLATION',
              date,
              employeeId: emp.id,
              title: `Preferred off day overridden: ${emp.name}`,
              description: `${emp.name} prefers ${DAY_NAMES_SHORT[emp.preferredOffDay]} off, but was scheduled on ${formatShortDate(date)} to satisfy mandatory client coverage.`,
              recommendations: [],
            });
          }
        }
      } else {
        consecutiveWorkDays = 0;
      }

      if (consecutiveWorkDays === 7) {
        conflicts.push({
          id: `streak::${emp.id}::${date}`,
          severity: 'warning',
          type: 'CONSECUTIVE_DAYS',
          date,
          employeeId: emp.id,
          title: `7+ consecutive work days: ${emp.name}`,
          description: `${emp.name} reaches 7 consecutive working days on ${formatShortDate(date)} without a weekly off or holiday.`,
          recommendations: [],
        });
      }
    }

    if (empMaxStreak > maxConsecutiveStreak) maxConsecutiveStreak = empMaxStreak;
    if (empMaxStreak <= 6) employeesWithinStreakLimit += 1;
  }

  // Sort critical first, then by date
  conflicts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.date.localeCompare(b.date);
  });

  const criticalConflicts = conflicts.filter((c) => c.severity === 'critical').length;
  const warningConflicts = conflicts.filter((c) => c.severity === 'warning').length;

  const totalHardChecks = totalOperatingSlots + ctx.employees.length * days.length;
  const failedHardChecks = uncoveredBrandDays + understaffedBrandDays + employeeCriticalChecksFailed;
  const hardConstraintPassRate =
    totalHardChecks > 0
      ? Math.round(((totalHardChecks - failedHardChecks) / totalHardChecks) * 1000) / 10
      : 100;

  const endPerf = typeof performance !== 'undefined' ? performance.now() : 0;
  const measuredMs =
    solveTimeMs > 0
      ? Math.round(solveTimeMs * 10) / 10
      : Math.max(0.1, Math.round((endPerf - startPerf) * 10) / 10);

  const summary: RosterSummary = {
    totalOperatingSlots,
    coveredSlots,
    coverageRate:
      totalOperatingSlots > 0
        ? Math.round((coveredSlots / totalOperatingSlots) * 1000) / 10
        : 100,
    criticalConflicts,
    warningConflicts,
    uncoveredBrandDays,
    understaffedBrandDays,
    singleResourceBrandsCount: singleResourceBrandIds.size,
    singleResourceCoverageRate:
      singleResourceOperatingSlots > 0
        ? Math.round((singleResourceCoveredSlots / singleResourceOperatingSlots) * 1000) / 10
        : 100,
    multiEmployeeBrandsCount: multiEmployeeBrandIds.size,
    multiEmployeeCoverageRate:
      multiEmployeeOperatingSlots > 0
        ? Math.round((multiEmployeeCoveredSlots / multiEmployeeOperatingSlots) * 1000) / 10
        : 100,
    hardConstraintPassRate,
    preferenceHonorRate:
      totalPreferredOffOpportunities > 0
        ? Math.round((honoredPreferredOffs / totalPreferredOffOpportunities) * 1000) / 10
        : 100,
    fairnessStreakComplianceRate:
      ctx.employees.length > 0
        ? Math.round((employeesWithinStreakLimit / ctx.employees.length) * 1000) / 10
        : 100,
    avgWeeklyOffsPerEmployee:
      ctx.employees.length > 0
        ? Math.round((totalWeeklyOffs / ctx.employees.length) * 10) / 10
        : 0,
    maxConsecutiveStreak,
    solveTimeMs: measuredMs,
  };

  return { conflicts, summary, coverageGrid };
}

export function generateMonthlyRoster(
  ctx: SchedulerContext,
  existingLockedEntries?: Record<string, RosterEntry>
): MonthlyRoster {
  const genStart = typeof performance !== 'undefined' ? performance.now() : 0;
  const days = getMonthDays(ctx.month);
  const entries: Record<string, RosterEntry> = {};
  const brandsById = new Map(ctx.brands.map((b) => [b.id, b]));

  // Pre-compute each employee's assigned brand-process pairs
  const empAssignedPairs = new Map<string, { brandId: string; processId: string }[]>();
  const processAssigneeCount = new Map<string, number>();

  for (const a of ctx.assignments) {
    if (!empAssignedPairs.has(a.employeeId)) {
      empAssignedPairs.set(a.employeeId, []);
    }
    for (const pid of a.processIds) {
      empAssignedPairs.get(a.employeeId)!.push({ brandId: a.brandId, processId: pid });
      const key = `${a.brandId}::${pid}`;
      processAssigneeCount.set(key, (processAssigneeCount.get(key) ?? 0) + 1);
    }
  }

  // Initialize entries with hard constraints (planned leave, comp-off, unavailable) & locked overrides
  for (const emp of ctx.employees) {
    for (const date of days) {
      const key = getEntryKey(emp.id, date);
      const lockedEntry = existingLockedEntries?.[key];
      if (lockedEntry?.locked) {
        entries[key] = { ...lockedEntry };
        continue;
      }

      const hardLeave = getEmployeeHardLeaveStatus(emp, date);
      if (hardLeave) {
        entries[key] = {
          date,
          employeeId: emp.id,
          status: hardLeave,
        };
        continue;
      }

      // Check Public Holiday
      const holiday = ctx.holidays.find((h) => h.date === date);
      if (holiday && emp.holidayEligible) {
        const pairs = empAssignedPairs.get(emp.id) ?? [];
        const anyMandatoryHolidayOp = pairs.some((p) => {
          const brand = brandsById.get(p.brandId);
          const cfg = brand?.processes.find((pr) => pr.processId === p.processId);
          if (!cfg) return false;
          return getRequiredStaffForDate(cfg, date, ctx.holidays).isOperating;
        });

        if (!anyMandatoryHolidayOp) {
          entries[key] = {
            date,
            employeeId: emp.id,
            status: 'PUBLIC_HOLIDAY',
            note: holiday.name,
          };
          continue;
        }
      }

      entries[key] = {
        date,
        employeeId: emp.id,
        status: 'WORK',
      };
    }
  }

  // Helper: count how many employees currently have status === 'WORK' for (brandId, processId) on date
  const countWorkingForProcess = (brandId: string, processId: string, date: string): number => {
    let count = 0;
    for (const a of ctx.assignments) {
      if (a.brandId === brandId && a.processIds.includes(processId)) {
        const e = entries[getEntryKey(a.employeeId, date)];
        if (e?.status === 'WORK') count += 1;
      }
    }
    return count;
  };

  // Build weekly buckets (7-day chunks, merging last <3 day tail only if needed)
  const weekBuckets: string[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weekBuckets.push(days.slice(i, i + 7));
  }

  // Order employees: fixed-off first, then single-resource / fewer teammates, then shared-process
  const sortedEmployees = [...ctx.employees].sort((a, b) => {
    if (a.weeklyOffRule !== b.weeklyOffRule) {
      return a.weeklyOffRule === 'fixed' ? -1 : 1;
    }
    const aPairs = empAssignedPairs.get(a.id)?.length ?? 0;
    const bPairs = empAssignedPairs.get(b.id)?.length ?? 0;
    return bPairs - aPairs;
  });

  // Allocate Weekly Offs per week bucket
  for (const emp of sortedEmployees) {
    const pairs = empAssignedPairs.get(emp.id) ?? [];

    if (emp.weeklyOffRule === 'fixed' && emp.fixedOffDay !== undefined) {
      for (const date of days) {
        const key = getEntryKey(emp.id, date);
        const entry = entries[key];
        if (!entry || entry.locked || entry.status !== 'WORK') continue;
        if (getDayOfWeek(date) === emp.fixedOffDay) {
          entries[key] = {
            ...entry,
            status: 'WEEKLY_OFF',
            note: `Fixed ${DAY_NAMES_SHORT[emp.fixedOffDay]} off`,
          };
        }
      }
      continue;
    }

    // Rotational weekly off allocation per bucket
    let lastOffIndex = -4;
    for (let bIdx = 0; bIdx < weekBuckets.length; bIdx++) {
      const bucket = weekBuckets[bIdx];
      // If trailing bucket has <= 2 days and employee had an off recently, skip extra off
      if (bucket.length <= 2) {
        const firstIdx = days.indexOf(bucket[0]);
        if (firstIdx - lastOffIndex <= 5) continue;
      }

      // Check if an off or holiday/leave is already locked in this bucket
      const alreadyHasOffInBucket = bucket.some((d) => {
        const st = entries[getEntryKey(emp.id, d)]?.status;
        return st === 'WEEKLY_OFF' || st === 'PLANNED_LEAVE' || st === 'COMP_OFF';
      });
      if (alreadyHasOffInBucket) {
        const offDay = bucket.find((d) => {
          const st = entries[getEntryKey(emp.id, d)]?.status;
          return st === 'WEEKLY_OFF' || st === 'PLANNED_LEAVE' || st === 'COMP_OFF';
        });
        if (offDay) lastOffIndex = days.indexOf(offDay);
        continue;
      }

      let bestDate: string | null = null;
      let bestScore = -Infinity;

      for (const date of bucket) {
        const entry = entries[getEntryKey(emp.id, date)];
        if (!entry || entry.locked || entry.status !== 'WORK') continue;

        const dayIdx = days.indexOf(date);
        const dow = getDayOfWeek(date);
        let score = 0;

        // 1. Evaluate mandatory coverage impact if emp takes WEEKLY_OFF on `date`
        let brokenMandatorySlots = 0;
        let nonOperatingCount = 0;

        for (const p of pairs) {
          const brand = brandsById.get(p.brandId);
          const cfg = brand?.processes.find((pr) => pr.processId === p.processId);
          if (!cfg) continue;
          const { isOperating, required } = getRequiredStaffForDate(
            cfg,
            date,
            ctx.holidays
          );
          if (!isOperating) {
            nonOperatingCount += 1;
            continue;
          }
          const currentWorking = countWorkingForProcess(p.brandId, p.processId, date);
          if (currentWorking - 1 < required) {
            brokenMandatorySlots += 1;
          }
        }

        score -= brokenMandatorySlots * 1000;
        score += nonOperatingCount * 20;

        // 2. Preference bonus
        if (emp.preferredOffDay !== undefined && dow === emp.preferredOffDay) {
          score += 55;
        } else if (dow === 0) {
          score += 12; // Slight natural preference for Sunday if safe
        }

        // 3. Fair spacing (~6-7 days apart)
        const gap = dayIdx - lastOffIndex;
        if (gap < 4) score -= 40;
        else if (gap >= 5 && gap <= 8) score += 25;

        // 4. Staggering across teammates sharing the same brand
        let teammatesAlreadyOff = 0;
        for (const p of pairs) {
          for (const a of ctx.assignments) {
            if (a.brandId === p.brandId && a.employeeId !== emp.id) {
              const te = entries[getEntryKey(a.employeeId, date)];
              if (te && te.status !== 'WORK') teammatesAlreadyOff += 1;
            }
          }
        }
        score -= teammatesAlreadyOff * 30;

        if (score > bestScore) {
          bestScore = score;
          bestDate = date;
        }
      }

      if (bestDate) {
        entries[getEntryKey(emp.id, bestDate)] = {
          ...entries[getEntryKey(emp.id, bestDate)],
          status: 'WEEKLY_OFF',
          note: 'Rotational weekly off',
        };
        lastOffIndex = days.indexOf(bestDate);
      }
    }
  }

  // If a Public Holiday falls on a 365-day multi-employee process where working > required,
  // allow excess staff to take PUBLIC_HOLIDAY fairly
  for (const holiday of ctx.holidays) {
    if (!days.includes(holiday.date)) continue;
    for (const emp of ctx.employees) {
      if (!emp.holidayEligible) continue;
      const key = getEntryKey(emp.id, holiday.date);
      const entry = entries[key];
      if (!entry || entry.locked || entry.status !== 'WORK') continue;

      const pairs = empAssignedPairs.get(emp.id) ?? [];
      const canSafelyTakeHoliday =
        pairs.length > 0 &&
        pairs.every((p) => {
          const brand = brandsById.get(p.brandId);
          const cfg = brand?.processes.find((pr) => pr.processId === p.processId);
          if (!cfg) return true;
          const { isOperating, required } = getRequiredStaffForDate(
            cfg,
            holiday.date,
            ctx.holidays
          );
          if (!isOperating) return true;
          return countWorkingForProcess(p.brandId, p.processId, holiday.date) - 1 >= required;
        });

      if (canSafelyTakeHoliday) {
        entries[key] = {
          ...entry,
          status: 'PUBLIC_HOLIDAY',
          note: holiday.name,
        };
      }
    }
  }

  const genEnd = typeof performance !== 'undefined' ? performance.now() : 0;
  const { conflicts, summary } = validateRoster(
    ctx.month,
    entries,
    ctx,
    Math.max(0.2, genEnd - genStart)
  );

  return {
    month: ctx.month,
    generatedAt: new Date().toISOString(),
    entries,
    conflicts,
    summary,
    status: 'draft',
  };
}

export function applyManualCellEdit(
  roster: MonthlyRoster,
  employeeId: string,
  date: string,
  newStatus: RosterDayStatus,
  note: string | undefined,
  tempCovers: RosterEntry['tempCovers'],
  ctx: Omit<SchedulerContext, 'month'>
): MonthlyRoster {
  const key = getEntryKey(employeeId, date);
  const nextEntries: Record<string, RosterEntry> = {
    ...roster.entries,
    [key]: {
      date,
      employeeId,
      status: newStatus,
      tempCovers: newStatus === 'WORK' ? tempCovers : undefined,
      locked: true,
      note,
    },
  };

  const { conflicts, summary } = validateRoster(roster.month, nextEntries, ctx);
  return {
    ...roster,
    entries: nextEntries,
    conflicts,
    summary,
  };
}

export function applyBackupCover(
  roster: MonthlyRoster,
  backupEmployeeId: string,
  date: string,
  brandId: string,
  processId: string,
  ctx: Omit<SchedulerContext, 'month'>
): MonthlyRoster {
  const key = getEntryKey(backupEmployeeId, date);
  const current = roster.entries[key] ?? {
    date,
    employeeId: backupEmployeeId,
    status: 'WORK' as RosterDayStatus,
  };

  const existingCovers = current.tempCovers ? [...current.tempCovers] : [];
  const brandCover = existingCovers.find((c) => c.brandId === brandId);
  if (brandCover) {
    if (!brandCover.processIds.includes(processId)) {
      brandCover.processIds = [...brandCover.processIds, processId];
    }
  } else {
    existingCovers.push({
      brandId,
      processIds: [processId],
      isTemporaryCover: true,
    });
  }

  const nextEntries: Record<string, RosterEntry> = {
    ...roster.entries,
    [key]: {
      ...current,
      status: 'WORK',
      tempCovers: existingCovers,
      locked: true,
      note:
        current.status !== 'WORK'
          ? `Pulled from ${current.status.replace('_', ' ').toLowerCase()} for cover`
          : current.note ?? 'Temporary backup cover assigned',
    },
  };

  const { conflicts, summary } = validateRoster(roster.month, nextEntries, ctx);
  return {
    ...roster,
    entries: nextEntries,
    conflicts,
    summary,
  };
}

export type BulkShiftOperation =
  | {
      kind: 'set_status';
      status: RosterDayStatus;
      note?: string;
      preserveHardLeaves: boolean;
    }
  | {
      kind: 'shift_days';
      offsetDays: number;
      note?: string;
      preserveHardLeaves: boolean;
    };

export function applyBulkSwap(
  roster: MonthlyRoster,
  empAId: string,
  empBId: string,
  dates: string[],
  options: {
    swapTempCovers: boolean;
    preserveHardLeaves: boolean;
    note?: string;
  },
  ctx: Omit<SchedulerContext, 'month'>
): { updatedRoster: MonthlyRoster; swappedCount: number } {
  if (!empAId || !empBId || empAId === empBId || dates.length === 0) {
    return { updatedRoster: roster, swappedCount: 0 };
  }

  const empA = ctx.employees.find((e) => e.id === empAId);
  const empB = ctx.employees.find((e) => e.id === empBId);
  if (!empA || !empB) {
    return { updatedRoster: roster, swappedCount: 0 };
  }

  const nextEntries: Record<string, RosterEntry> = { ...roster.entries };
  let swappedCount = 0;

  for (const date of dates) {
    if (options.preserveHardLeaves) {
      if (
        getEmployeeHardLeaveStatus(empA, date) !== null ||
        getEmployeeHardLeaveStatus(empB, date) !== null
      ) {
        continue;
      }
    }

    const keyA = getEntryKey(empAId, date);
    const keyB = getEntryKey(empBId, date);
    const entryA = nextEntries[keyA] ?? {
      date,
      employeeId: empAId,
      status: 'WORK' as RosterDayStatus,
    };
    const entryB = nextEntries[keyB] ?? {
      date,
      employeeId: empBId,
      status: 'WORK' as RosterDayStatus,
    };

    const nextStatusA = entryB.status;
    const nextStatusB = entryA.status;

    const nextCoversA =
      nextStatusA === 'WORK'
        ? options.swapTempCovers
          ? entryB.tempCovers
          : entryA.tempCovers
        : undefined;
    const nextCoversB =
      nextStatusB === 'WORK'
        ? options.swapTempCovers
          ? entryA.tempCovers
          : entryB.tempCovers
        : undefined;

    nextEntries[keyA] = {
      date,
      employeeId: empAId,
      status: nextStatusA,
      tempCovers: nextCoversA,
      locked: true,
      note: options.note || `Swapped shift with ${empB.name}`,
    };
    nextEntries[keyB] = {
      date,
      employeeId: empBId,
      status: nextStatusB,
      tempCovers: nextCoversB,
      locked: true,
      note: options.note || `Swapped shift with ${empA.name}`,
    };
    swappedCount += 1;
  }

  const { conflicts, summary } = validateRoster(roster.month, nextEntries, ctx);
  return {
    updatedRoster: {
      ...roster,
      entries: nextEntries,
      conflicts,
      summary,
    },
    swappedCount,
  };
}

export function applyBulkShiftUpdate(
  roster: MonthlyRoster,
  employeeIds: string[],
  dates: string[],
  operation: BulkShiftOperation,
  ctx: Omit<SchedulerContext, 'month'>
): { updatedRoster: MonthlyRoster; modifiedCells: number } {
  if (employeeIds.length === 0 || dates.length === 0) {
    return { updatedRoster: roster, modifiedCells: 0 };
  }

  const monthDays = getMonthDays(roster.month);
  const dayIndexByDate = new Map(monthDays.map((d, idx) => [d, idx]));
  const employeesById = new Map(ctx.employees.map((e) => [e.id, e]));

  const nextEntries: Record<string, RosterEntry> = { ...roster.entries };
  let modifiedCells = 0;

  for (const empId of employeeIds) {
    const emp = employeesById.get(empId);
    if (!emp) continue;

    // Snapshot original month entries for this employee when shifting days
    const originalStatuses = new Map<string, RosterEntry>();
    if (operation.kind === 'shift_days') {
      for (const d of monthDays) {
        const k = getEntryKey(empId, d);
        originalStatuses.set(
          d,
          roster.entries[k] ?? {
            date: d,
            employeeId: empId,
            status: 'WORK' as RosterDayStatus,
          }
        );
      }
    }

    for (const date of dates) {
      if (operation.preserveHardLeaves && getEmployeeHardLeaveStatus(emp, date) !== null) {
        continue;
      }

      const key = getEntryKey(empId, date);
      const current = nextEntries[key] ?? {
        date,
        employeeId: empId,
        status: 'WORK' as RosterDayStatus,
      };

      if (operation.kind === 'set_status') {
        nextEntries[key] = {
          date,
          employeeId: empId,
          status: operation.status,
          tempCovers: operation.status === 'WORK' ? current.tempCovers : undefined,
          locked: true,
          note: operation.note ?? current.note,
        };
        modifiedCells += 1;
      } else {
        const idx = dayIndexByDate.get(date);
        if (idx === undefined) continue;
        // Shift backward/forward wrapping cleanly within monthDays
        const sourceIdx =
          (((idx - operation.offsetDays) % monthDays.length) + monthDays.length) %
          monthDays.length;
        const sourceDate = monthDays[sourceIdx];
        const sourceEntry = originalStatuses.get(sourceDate);
        if (!sourceEntry) continue;

        let nextStatus = sourceEntry.status;
        if (
          operation.preserveHardLeaves &&
          (nextStatus === 'PLANNED_LEAVE' ||
            nextStatus === 'COMP_OFF' ||
            nextStatus === 'UNAVAILABLE')
        ) {
          nextStatus = 'WORK';
        }

        nextEntries[key] = {
          date,
          employeeId: empId,
          status: nextStatus,
          tempCovers: nextStatus === 'WORK' ? current.tempCovers : undefined,
          locked: true,
          note:
            operation.note ??
            `Shifted ${operation.offsetDays > 0 ? `+${operation.offsetDays}` : operation.offsetDays}d`,
        };
        modifiedCells += 1;
      }
    }
  }

  const { conflicts, summary } = validateRoster(roster.month, nextEntries, ctx);
  return {
    updatedRoster: {
      ...roster,
      entries: nextEntries,
      conflicts,
      summary,
    },
    modifiedCells,
  };
}

export function evaluateIncrementalChange(
  previousRoster: MonthlyRoster,
  nextEmployees: Employee[],
  nextBrands: Brand[],
  nextAssignments: Assignment[],
  ctxBase: Pick<SchedulerContext, 'pods' | 'processes' | 'holidays'>,
  changeTitle: string
): { updatedRoster: MonthlyRoster; report: ChangeImpactReport } {
  const ctx: SchedulerContext = {
    month: previousRoster.month,
    pods: ctxBase.pods,
    processes: ctxBase.processes,
    brands: nextBrands,
    employees: nextEmployees,
    assignments: nextAssignments,
    holidays: ctxBase.holidays,
  };

  // Update entries in-place for hard leaves/unavailability without wiping unaffected days
  const days = getMonthDays(previousRoster.month);
  const nextEntries: Record<string, RosterEntry> = { ...previousRoster.entries };

  for (const emp of nextEmployees) {
    for (const date of days) {
      const key = getEntryKey(emp.id, date);
      const hardStatus = getEmployeeHardLeaveStatus(emp, date);
      const existing = nextEntries[key];

      if (hardStatus) {
        nextEntries[key] = {
          date,
          employeeId: emp.id,
          status: hardStatus,
          note: 'Updated availability',
        };
      } else if (!existing) {
        nextEntries[key] = {
          date,
          employeeId: emp.id,
          status: 'WORK',
        };
      }
    }
  }

  const { conflicts, summary } = validateRoster(previousRoster.month, nextEntries, ctx);

  const prevConflictIds = new Set(
    previousRoster.conflicts.filter((c) => c.severity === 'critical').map((c) => c.id)
  );
  const newlyIntroducedConflicts = conflicts.filter(
    (c) => c.severity === 'critical' && !prevConflictIds.has(c.id)
  );
  const resolvedCount = previousRoster.conflicts.filter(
    (c) => c.severity === 'critical' && !conflicts.some((nc) => nc.id === c.id)
  ).length;

  const resilienceNotes: string[] = [];
  if (newlyIntroducedConflicts.length === 0) {
    resilienceNotes.push(
      'Remaining team capacity absorbs this change with zero new critical coverage gaps.'
    );
  } else {
    const brandsImpacted = new Set(
      newlyIntroducedConflicts.map((c) => c.brandId).filter(Boolean)
    );
    resilienceNotes.push(
      `${newlyIntroducedConflicts.length} critical conflict(s) detected across ${brandsImpacted.size} brand(s).`
    );
    const hasRecommendations = newlyIntroducedConflicts.some(
      (c) => c.recommendations.length > 0
    );
    if (hasRecommendations) {
      resilienceNotes.push(
        'Backup pod specialists have been ranked and are ready for 1-click assignment.'
      );
    }
  }

  const updatedRoster: MonthlyRoster = {
    ...previousRoster,
    entries: nextEntries,
    conflicts,
    summary,
  };

  const report: ChangeImpactReport = {
    id: `impact::${Date.now()}`,
    title: changeTitle,
    summary:
      newlyIntroducedConflicts.length === 0
        ? 'No new coverage gaps introduced.'
        : `${newlyIntroducedConflicts.length} new critical issue(s) flagged for review.`,
    timestamp: new Date().toISOString(),
    previousCriticalCount: previousRoster.summary.criticalConflicts,
    newCriticalCount: summary.criticalConflicts,
    newlyIntroducedConflicts,
    resolvedConflictsCount: resolvedCount,
    resilienceNotes,
  };

  return { updatedRoster, report };
}

export interface AutoOptimizeProposal {
  id: string;
  conflictId: string;
  conflictTitle: string;
  date: string;
  brandId: string;
  brandName: string;
  processId: string;
  strategy: 'OFF_DAY_SWAP' | 'SPARE_CAPACITY_COVER' | 'CROSS_POD_BACKUP';
  employeeId: string;
  employeeName: string;
  podName: string;
  swapRestDate?: string;
  rationale: string;
  score: number;
  before: RosterSummary;
  after: RosterSummary;
  updatedRoster: MonthlyRoster;
}

export function findAutoOptimizeProposals(
  roster: MonthlyRoster,
  ctx: Omit<SchedulerContext, 'month'>,
  maxConflictsToScan = 12
): AutoOptimizeProposal[] {
  const days = getMonthDays(roster.month);
  const brandsById = new Map(ctx.brands.map((b) => [b.id, b]));
  const podsById = new Map(ctx.pods.map((p) => [p.id, p]));

  // Target open slot / coverage conflicts
  const openConflicts = roster.conflicts.filter(
    (c) =>
      (c.type === 'NO_COVERAGE' ||
        c.type === 'UNDERSTAFFED' ||
        c.type === 'LEAVE_CONFLICT') &&
      Boolean(c.brandId) &&
      Boolean(c.processId)
  );

  // Deduplicate by brandId + processId + date
  const seenSlots = new Set<string>();
  const targetConflicts: RosterConflict[] = [];
  for (const c of openConflicts) {
    const slotKey = `${c.brandId}::${c.processId}::${c.date}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);
    targetConflicts.push(c);
    if (targetConflicts.length >= maxConflictsToScan) break;
  }

  const proposals: AutoOptimizeProposal[] = [];

  for (const conflict of targetConflicts) {
    const brandId = conflict.brandId!;
    const processId = conflict.processId!;
    const date = conflict.date;
    const brand = brandsById.get(brandId);
    if (!brand) continue;

    const targetProcCfg = brand.processes.find((p) => p.processId === processId);
    const targetShift = targetProcCfg?.shiftWindow ?? 'flex';

    // Gather eligible candidate employees
    const candidateEmps: {
      emp: Employee;
      heuristicScore: number;
      isOff: boolean;
      hasSpareCapacity: boolean;
    }[] = [];

    for (const emp of ctx.employees) {
      if (getEmployeeHardLeaveStatus(emp, date) !== null) continue;
      const entry = roster.entries[getEntryKey(emp.id, date)];
      if (!entry) continue;

      const allocs = getEmployeeDailyAllocations(emp.id, entry, ctx.assignments);
      if (
        allocs.some((a) => a.brandId === brandId && a.processIds.includes(processId))
      ) {
        continue;
      }

      if (entry.status === 'WORK' && targetShift !== 'flex') {
        const windows = getShiftWindowsForEmployeeOnDay(
          emp.id,
          entry,
          ctx.assignments,
          brandsById
        );
        if (windows.size > 0 && !windows.has(targetShift)) continue;
      }

      const isOff =
        entry.status === 'WEEKLY_OFF' || entry.status === 'PUBLIC_HOLIDAY';
      const hasSpareCapacity =
        entry.status === 'WORK' && allocs.length < emp.maxBrandsCapacity;

      let hScore = 0;
      if (emp.podId === brand.podId) hScore += 35;
      if (emp.skills.includes(processId)) hScore += 30;
      if (hasSpareCapacity) hScore += 25;
      else if (isOff) hScore += 18;
      else hScore -= 15;
      if (emp.role === 'Pod Lead') hScore += 10;
      else if (emp.role === 'Senior Specialist') hScore += 5;

      candidateEmps.push({ emp, heuristicScore: hScore, isOff, hasSpareCapacity });
    }

    candidateEmps.sort((a, b) => b.heuristicScore - a.heuristicScore);
    const topCandidates = candidateEmps.slice(0, 6);

    const conflictProposals: AutoOptimizeProposal[] = [];

    for (const cand of topCandidates) {
      const { emp, isOff, hasSpareCapacity } = cand;
      const podName = podsById.get(emp.podId)?.name ?? emp.podId;

      if (isOff) {
        // Try swapping emp's off day from `date` to another safe WORK day within +-6 days
        const dateIdx = days.indexOf(date);
        let bestSwapRoster: MonthlyRoster | null = null;
        let bestRestDate: string | undefined;

        const nearbyDays = days
          .map((d, idx) => ({ d, dist: Math.abs(idx - dateIdx) }))
          .filter((item) => item.d !== date && item.dist <= 6)
          .sort((a, b) => a.dist - b.dist);

        // First assign cover on `date`
        const withCover = applyBackupCover(
          roster,
          emp.id,
          date,
          brandId,
          processId,
          ctx
        );

        for (const { d: restDate } of nearbyDays) {
          const restEntry = withCover.entries[getEntryKey(emp.id, restDate)];
          if (!restEntry || restEntry.status !== 'WORK') continue;
          if (getEmployeeHardLeaveStatus(emp, restDate) !== null) continue;

          const swapped = applyManualCellEdit(
            withCover,
            emp.id,
            restDate,
            'WEEKLY_OFF',
            `Rest day swapped from ${formatShortDate(date)}`,
            undefined,
            ctx
          );

          // Accept this rest swap if it introduces 0 new critical conflicts compared to withCover
          if (swapped.summary.criticalConflicts <= withCover.summary.criticalConflicts) {
            bestSwapRoster = swapped;
            bestRestDate = restDate;
            break;
          }
        }

        const chosenRoster = bestSwapRoster ?? withCover;
        const critReduced =
          roster.summary.criticalConflicts - chosenRoster.summary.criticalConflicts;
        const covGain =
          chosenRoster.summary.coverageRate - roster.summary.coverageRate;

        const skillTag = emp.skills.includes(processId)
          ? `Trained in ${processId}`
          : 'Cross-trained backup';
        const podTag =
          emp.podId === brand.podId ? `Same pod (${podName})` : podName;
        const swapTag = bestRestDate
          ? `Swaps Weekly Off from ${formatShortDate(date)} to ${formatShortDate(bestRestDate)} (fairness preserved)`
          : `Pulls from off-day on ${formatShortDate(date)} to cover shift`;

        const evalScore =
          critReduced * 100 +
          covGain * 10 +
          (bestRestDate ? 25 : 0) +
          cand.heuristicScore;

        conflictProposals.push({
          id: `opt::${conflict.id}::${emp.id}`,
          conflictId: conflict.id,
          conflictTitle: conflict.title,
          date,
          brandId,
          brandName: brand.name,
          processId,
          strategy: 'OFF_DAY_SWAP',
          employeeId: emp.id,
          employeeName: emp.name,
          podName,
          swapRestDate: bestRestDate,
          rationale: `${podTag} · ${skillTag} · ${swapTag}`,
          score: evalScore,
          before: roster.summary,
          after: chosenRoster.summary,
          updatedRoster: chosenRoster,
        });
      } else {
        const covered = applyBackupCover(
          roster,
          emp.id,
          date,
          brandId,
          processId,
          ctx
        );
        const critReduced =
          roster.summary.criticalConflicts - covered.summary.criticalConflicts;
        const covGain = covered.summary.coverageRate - roster.summary.coverageRate;

        const skillTag = emp.skills.includes(processId)
          ? `Trained in ${processId}`
          : 'Cross-trained backup';
        const podTag =
          emp.podId === brand.podId ? `Same pod (${podName})` : podName;
        const capTag = hasSpareCapacity
          ? `Uses spare daily brand capacity on ${formatShortDate(date)}`
          : `Temporary escalation cover on ${formatShortDate(date)}`;

        const evalScore = critReduced * 100 + covGain * 10 + cand.heuristicScore;

        conflictProposals.push({
          id: `opt::${conflict.id}::${emp.id}`,
          conflictId: conflict.id,
          conflictTitle: conflict.title,
          date,
          brandId,
          brandName: brand.name,
          processId,
          strategy:
            emp.podId === brand.podId ? 'SPARE_CAPACITY_COVER' : 'CROSS_POD_BACKUP',
          employeeId: emp.id,
          employeeName: emp.name,
          podName,
          rationale: `${podTag} · ${skillTag} · ${capTag}`,
          score: evalScore,
          before: roster.summary,
          after: covered.summary,
          updatedRoster: covered,
        });
      }
    }

    conflictProposals.sort((a, b) => b.score - a.score);
    proposals.push(...conflictProposals.slice(0, 3));
  }

  return proposals;
}

export interface EmployeeBurnoutRisk {
  employeeId: string;
  employeeName: string;
  podName: string;
  role: string;
  riskLevel: 'high' | 'elevated';
  maxConsecutiveWorkDays: number;
  streakRangeLabel: string;
  totalRestDays: number;
  weeklyOffDays: number;
  maxWorkDaysIn14d: number;
  reasons: string[];
}

export function computeEmployeeBurnoutRisks(
  roster: MonthlyRoster,
  employees: Employee[],
  pods: Pod[]
): EmployeeBurnoutRisk[] {
  const days = getMonthDays(roster.month);
  if (days.length === 0) return [];

  const podsById = new Map(pods.map((p) => [p.id, p]));
  const winLen = Math.min(14, days.length);
  const minRestThreshold =
    days.length >= 28 ? 4 : Math.max(1, Math.floor(days.length / 7));

  const risks: EmployeeBurnoutRisk[] = [];

  for (const emp of employees) {
    let currentStreak = 0;
    let currentStart = days[0];
    let maxStreak = 0;
    let bestStart = days[0];
    let bestEnd = days[0];
    let totalRestDays = 0;
    let weeklyOffDays = 0;
    const isWorkDay: number[] = [];

    for (const date of days) {
      const entry = roster.entries[getEntryKey(emp.id, date)];
      const status = entry?.status ?? 'WORK';
      if (status === 'WORK') {
        if (currentStreak === 0) currentStart = date;
        currentStreak += 1;
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          bestStart = currentStart;
          bestEnd = date;
        }
        isWorkDay.push(1);
      } else {
        currentStreak = 0;
        totalRestDays += 1;
        if (status === 'WEEKLY_OFF') weeklyOffDays += 1;
        isWorkDay.push(0);
      }
    }

    let maxWorkDaysIn14d = 0;
    let rolling = 0;
    for (let i = 0; i < isWorkDay.length; i++) {
      rolling += isWorkDay[i];
      if (i >= winLen) {
        rolling -= isWorkDay[i - winLen];
      }
      if (i >= winLen - 1 && rolling > maxWorkDaysIn14d) {
        maxWorkDaysIn14d = rolling;
      }
    }

    const hasLongStreak = maxStreak >= 7;
    const hasLowRest = totalRestDays < minRestThreshold;
    const hasDense14d = winLen === 14 && maxWorkDaysIn14d >= 13;

    if (!hasLongStreak && !hasLowRest && !hasDense14d) continue;

    const streakRangeLabel =
      bestStart === bestEnd
        ? formatShortDate(bestStart)
        : `${formatShortDate(bestStart)}–${formatShortDate(bestEnd)}`;

    const reasons: string[] = [];
    if (hasLongStreak) {
      reasons.push(`${maxStreak}d streak (${streakRangeLabel})`);
    }
    if (hasLowRest) {
      reasons.push(`${totalRestDays}d rest in month`);
    }
    if (hasDense14d) {
      reasons.push(`${maxWorkDaysIn14d}/14d work`);
    }

    const riskLevel: 'high' | 'elevated' =
      maxStreak >= 8 || totalRestDays <= 2 || hasDense14d ? 'high' : 'elevated';

    risks.push({
      employeeId: emp.id,
      employeeName: emp.name,
      podName: podsById.get(emp.podId)?.name ?? emp.podId,
      role: emp.role,
      riskLevel,
      maxConsecutiveWorkDays: maxStreak,
      streakRangeLabel,
      totalRestDays,
      weeklyOffDays,
      maxWorkDaysIn14d,
      reasons,
    });
  }

  risks.sort((a, b) => {
    if (a.riskLevel !== b.riskLevel) {
      return a.riskLevel === 'high' ? -1 : 1;
    }
    if (b.maxConsecutiveWorkDays !== a.maxConsecutiveWorkDays) {
      return b.maxConsecutiveWorkDays - a.maxConsecutiveWorkDays;
    }
    return a.totalRestDays - b.totalRestDays;
  });

  return risks;
}

