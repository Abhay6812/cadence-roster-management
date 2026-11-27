# Cadence — Smart Roster Management System

A minimalist, constraint-aware roster management system built for multi-brand, multi-process D2C customer experience and operations teams.

## Setup & Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Type-check:

```bash
npm run lint
```

No external database or secrets are required to run or evaluate the application. State persists automatically in browser `localStorage`, and a **Reset Sample Data** button in the sidebar restores the default 32-employee, 20-brand, 4-pod dataset at any time.

---

## Key Capabilities

- **Central Operational Database**: 32 employees across 4 pods (each with a Pod Lead), 5 processes (`CS`, `ACC`, `RET`, `NDR`, `VIP`), and 20 D2C brands (16 single-resource brands [80%] and 4 multi-employee brands [20%]).
- **Distinct Brand vs. Employee Schedules**: Separates each brand-process operating calendar (`365_days`, `daily_except_holidays`, `no_sundays_no_holidays`, `weekdays_only`, plus day-of-week minimum staffing overrides) from individual employee weekly-off policies, leaves, comp-offs, and preferences.
- **Deterministic Constraint Solver & Live Validator**: Generates monthly rosters while staggering teammate weekly offs, honoring planned leaves/comp-offs, and flagging hard conflicts (`NO_COVERAGE`, `UNDERSTAFFED`, `LEAVE_CONFLICT`, `CROSS_BRAND_GAP`, `INCOMPATIBLE_SHIFT`) separately from soft warnings (`PREFERENCE_VIOLATION`, `CONSECUTIVE_DAYS`).
- **Operational Summary Strip & Risk Alerts**: Displays Coverage Accuracy (with a Recharts daily coverage sparkline), Hard Constraint Pass Rate, Multi vs. Single-Staff SLA, Weekly-Off Fairness, a **KPI Warning** system for below-threshold metrics, and a **Burnout Risk** indicator flagging employees with high consecutive work streaks or low rest periods—complete with direct links to each employee's profile to adjust upcoming shifts.
- **Auto-Optimize & Bulk Shift / Swap**: Scans open coverage slots and conflicts to propose ranked employee swaps (including atomic off-day rebalancing) with a live **Before vs. After** metrics preview, alongside a bulk shift/swap tool for multi-day team schedule adjustments.
- **5 Stakeholder Views + 3D Templates**: Company-Wide, Pod-Wise, Brand-Wise (`actual/required` matrix), Process-Wise, and Employee-Wise monthly calendar views, plus interactive Three.js 3D roster visualizations (`3D Views`).
- **Audit Trail & CSV Export**: Logs manual roster edits, bulk swaps, optimizations, and rule changes with actor, timestamp, and before/after metric deltas, plus one-click CSV export.

---

## 8. Tell Us How You Think

### 1. How did you model employees, brands, processes, pods, and their relationships?
I modeled the domain using normalized relational entities rather than a flat calendar grid (`src/types/roster.ts`):
- **Pods** group employees and brands under a designated `Pod Lead`.
- **Brands** contain an array of `BrandProcessConfig` objects, allowing different processes within the same brand (e.g., `CS` vs. `NDR` on Lumina Botanics) to have completely independent operating calendars, shift windows (`day`, `evening`, `flex`), and day-of-week minimum staffing requirements (`dayOfWeekMinStaff`).
- **Employees** store role, pod membership, skills, max daily brand capacity, weekly-off policy (`fixed` vs. `rotational` + soft `preferredOffDay`), holiday eligibility, planned leaves, comp-offs, and unavailable dates.
- **Assignments** act as the many-to-many join linking an `Employee` to a `(Brand, processIds[])` pair. Single-resource brands have one assignment covering all processes for that brand; multi-employee brands have multiple assignments either partitioned by process or overlapping on shared processes.
- **RosterEntries** represent the scheduled state per `(employeeId, date)`, with optional `tempCovers` and `locked` flags so manual overrides or temporary covers remain cleanly separated from permanent assignments.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?
`generateMonthlyRoster` (`src/engine/scheduler.ts`) runs in four deterministic passes:
1. Preserves any manually `locked` entries and applies hard unavailability (`PLANNED_LEAVE`, `COMP_OFF`, `UNAVAILABLE`).
2. Resolves Public Holidays by checking whether any of an employee's assigned brand-processes mandate operation on that holiday (`365_days`), while allowing excess capacity on multi-employee teams to take the holiday fairly.
3. Allocates weekly offs across 7-day buckets: fixed-off employees receive their designated weekday, while rotational employees are scored candidate-by-candidate against mandatory client coverage impact (`-1000` penalty if an off day breaks `minStaff`), teammate staggering (`-30` per teammate already off), fair spacing (`5–8` day gap), and soft preference (`+55` for `preferredOffDay`).
4. Runs `validateRoster` independently over the resulting schedule to build the full `(brand, process, date)` coverage grid, compute accuracy/fairness/burnout metrics, and emit structured `RosterConflict` records whenever hard constraints or soft preferences are violated.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?
- **Single-resource brands** have zero internal redundancy: if the sole assigned employee is on leave or weekly off on a required operating day, coverage immediately drops to `0/1` (`NO_COVERAGE`) and the validator surfaces ranked cross-trained pod backups (`BackupRecommendation[]`) for temporary cover. The Summary Strip also tracks Single-Staff vs. Multi-Staff SLA separately so single-resource risk is never masked by team averages.
- **Multi-employee brands** either partition processes across specialists or share processes with higher `minStaff` (e.g., Volt Athletics `CS` requires 2 Mon–Sat, 1 Sun). During generation, the solver staggers weekly offs across teammates so `actual >= required` holds on every operating day without manual intervention.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?
`evaluateCoverageGrid` detects that `actual === 0` against `required >= 1` for every operating process of that brand and emits a `NO_COVERAGE` critical conflict explicitly identifying the single-resource account. If that employee manages multiple single-resource brands (e.g., Simran Kaur on Orbit Audio & VoltEdge), `validateRoster` additionally emits a `CROSS_BRAND_GAP` conflict grouping all simultaneously impacted brands, and both the **Conflict Inspector** and **Auto-Optimize** engine compute ranked backup or off-day swap proposals (prioritizing same-pod specialists with matching skills, compatible shift windows, and spare capacity).

### 5. How does your system handle conflicting requirements or insufficient staffing?
It never silently hides an invalid schedule. Hard constraints (approved leaves, `minStaff` coverage, incompatible `day`/`evening` shift windows) are strictly separated from soft preferences (preferred weekly-off day, 7+ consecutive work streaks, and burnout rest thresholds). When mandatory requirements cannot be satisfied—such as a single-resource `365_days` brand requiring a weekly off without a standing backup—the solver still protects rest days, surfaces the resulting `critical` gaps in the Conflicts queue and KPI Warning strip, and blocks `Publish Roster` until critical conflicts are resolved.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?
- **Automated**: Calendar evaluation across heterogeneous brand rules, weekly-off staggering for multi-employee teams, public holiday eligibility checks, full-matrix conflict detection, cross-brand blast-radius simulation, KPI threshold & Burnout Risk flagging, and candidate scoring in **Auto-Optimize** (including atomic off-day swap rebalancing with Before/After metric previews).
- **Human-controlled**: Approving proposed Auto-Optimize swaps or temporary cross-brand covers, executing Bulk Shifts/Swaps, granting leaves/comp-offs, locking manual cell overrides, and publishing a draft roster. Coverage trade-offs depend on operational context (client sensitivity, fatigue, and team fairness), so the system quantifies impact and recommends ranked options while keeping final approval and an accountable **Audit Trail** under human control.

### 7. If the company doubled its team and brand count, what would you change about your solution?
1. Move persistence and scheduling from client-side `localStorage` to a PostgreSQL + Node/Python backend so pod leads can collaborate concurrently with optimistic locking, role-based access, and server-side audit logs.
2. Replace greedy sequential weekly-off scoring with an integer linear programming / constraint solver (e.g., OR-Tools CP-SAT) on the server to guarantee globally optimal weekly-off staggering across 60+ employees and denser multi-brand dependency graphs.
3. Virtualize the monthly matrix rows and columns (e.g., `@tanstack/react-virtual`) and pre-index coverage deltas incrementally so UI interactions stay responsive at 60fps.

### 8. If you had one additional week to work on this, what would you improve first?
1. **Rolling Cross-Month Streak Carry-Over**: Feed the trailing 6–14 days of the prior month's published roster into the solver and Burnout Risk detector so consecutive-work-day fairness and rest-day checks remain seamless across month boundaries.
2. **Multi-User Backend & Pod Lead Sign-Offs**: Persist rosters, approvals, and the Audit Trail in a shared database with per-pod sign-off gates before final company-wide publishing.
3. **Calendar/Slack Handoff Notifications & Shift Templates**: Send automated alerts when a single-resource brand enters an uncovered window or a teammate accepts a temporary cover, along with downloadable iCal feeds per employee.

