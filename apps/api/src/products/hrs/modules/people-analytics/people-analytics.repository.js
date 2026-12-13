/**
 * Read-only aggregates for the HR and employee self-service dashboards (Suntek-HRS). SQL only: one
 * aggregate query per figure group, filtered on organization_id and the caller's branch scope
 * (`branchIds`, null = every branch), inside the caller's withTenant transaction. Months are
 * 'YYYY-MM' buckets of calendar dates; money is summed in SQL and returned as paise text.
 */
const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

/** Employees by employment status. */
export const headcountByStatus = (trx, org, branchIds) =>
  scoped(trx('employees as e').where('e.organization_id', org), 'e.branch_id', branchIds)
    .groupBy('e.employment_status')
    .select('e.employment_status as status', trx.raw('count(*)::int AS n'));

/** Working employees (active or on notice) by department. */
export const headcountByDepartment = (trx, org, branchIds) =>
  scoped(
    trx('employees as e')
      .leftJoin('departments as d', function joinDept() {
        this.on('d.id', '=', 'e.department_id').andOn(
          'd.organization_id',
          '=',
          'e.organization_id',
        );
      })
      .where('e.organization_id', org)
      .whereIn('e.employment_status', ['active', 'on_notice']),
    'e.branch_id',
    branchIds,
  )
    .groupBy('d.name')
    .orderBy([
      { column: 'n', order: 'desc' },
      { column: 'd.name', order: 'asc' },
    ])
    .select(
      trx.raw("coalesce(d.name, 'No department') AS department"),
      trx.raw('count(*)::int AS n'),
    );

/** Today: working headcount, who has checked in, who was late, who is on approved leave. */
export const today = async (trx, org, branchIds, date) => {
  const people = await scoped(
    trx('employees as e')
      .where('e.organization_id', org)
      .whereIn('e.employment_status', ['active', 'on_notice'])
      .where('e.joining_date', '<=', date),
    'e.branch_id',
    branchIds,
  ).first(trx.raw('count(*)::int AS n'));
  const days = await scoped(
    trx('attendance_days as a').where({ 'a.organization_id': org, 'a.work_date': date }),
    'a.branch_id',
    branchIds,
  ).first(
    trx.raw('count(*) FILTER (WHERE a.first_in IS NOT NULL)::int AS checked_in'),
    trx.raw('count(*) FILTER (WHERE a.is_late)::int AS late'),
  );
  const leave = await scoped(
    trx('leave_requests as l')
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'l.employee_id').andOn('e.organization_id', '=', 'l.organization_id');
      })
      .where({ 'l.organization_id': org, 'l.status': 'approved' })
      .where('l.start_date', '<=', date)
      .where('l.end_date', '>=', date),
    'e.branch_id',
    branchIds,
  ).first(trx.raw('count(DISTINCT l.employee_id)::int AS n'));
  return {
    headcount: people?.n ?? 0,
    checkedIn: days?.checked_in ?? 0,
    late: days?.late ?? 0,
    onLeave: leave?.n ?? 0,
  };
};

/**
 * Attendance per month from `from` to `to`: days worked (present, half day or reduced hours, as on
 * the owner dashboard), absent, incomplete, on leave and late.
 * `employeeId` limits it to one employee (self-service).
 */
export const attendanceByMonth = (trx, org, branchIds, from, to, employeeId = null) => {
  const q = scoped(
    trx('attendance_days as a')
      .where('a.organization_id', org)
      .whereBetween('a.work_date', [from, to]),
    'a.branch_id',
    branchIds,
  );
  if (employeeId) q.where('a.employee_id', employeeId);
  return q
    .groupBy('bucket')
    .orderBy('bucket')
    .select(
      trx.raw("to_char(a.work_date, 'YYYY-MM') AS bucket"),
      trx.raw(
        "count(*) FILTER (WHERE a.status IN ('present', 'half_day', 'reduced_hours'))::int AS worked",
      ),
      trx.raw("count(*) FILTER (WHERE a.status = 'absent')::int AS absent"),
      trx.raw("count(*) FILTER (WHERE a.status = 'incomplete')::int AS incomplete"),
      trx.raw("count(*) FILTER (WHERE a.status = 'leave')::int AS on_leave"),
      trx.raw('count(*) FILTER (WHERE a.is_late)::int AS late'),
    );
};

/** Approved leave days that start in the period, by leave type. */
export const leaveByType = (trx, org, branchIds, from, to) =>
  scoped(
    trx('leave_requests as l')
      .join('leave_types as t', function joinType() {
        this.on('t.id', '=', 'l.leave_type_id').andOn(
          't.organization_id',
          '=',
          'l.organization_id',
        );
      })
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'l.employee_id').andOn('e.organization_id', '=', 'l.organization_id');
      })
      .where({ 'l.organization_id': org, 'l.status': 'approved' })
      .whereBetween('l.start_date', [from, to]),
    'e.branch_id',
    branchIds,
  )
    .groupBy('t.name')
    .orderBy([
      { column: 'days', order: 'desc' },
      { column: 't.name', order: 'asc' },
    ])
    .select(
      't.name as type',
      trx.raw('sum(l.days)::text AS days'),
      trx.raw('count(*)::int AS requests'),
    );

/** Requests waiting for a decision: leave and attendance corrections. */
export const pendingHr = async (trx, org, branchIds) => {
  const leave = await scoped(
    trx('leave_requests as l')
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'l.employee_id').andOn('e.organization_id', '=', 'l.organization_id');
      })
      .where({ 'l.organization_id': org, 'l.status': 'pending' }),
    'e.branch_id',
    branchIds,
  ).first(trx.raw('count(*)::int AS n'));
  const corrections = await scoped(
    trx('attendance_regularizations as g')
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'g.employee_id').andOn('e.organization_id', '=', 'g.organization_id');
      })
      .where({ 'g.organization_id': org, 'g.status': 'pending' }),
    'e.branch_id',
    branchIds,
  ).first(trx.raw('count(*)::int AS n'));
  return { leaveRequests: leave?.n ?? 0, corrections: corrections?.n ?? 0 };
};

/** Claims, loans and salary advances waiting for a decision, and approved ones not yet paid out. */
export const pendingClaims = (trx, org, branchIds) =>
  scoped(
    trx('employee_claims as c')
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'c.employee_id').andOn('e.organization_id', '=', 'c.organization_id');
      })
      .where('c.organization_id', org),
    'e.branch_id',
    branchIds,
  ).first(
    trx.raw("count(*) FILTER (WHERE c.status = 'pending' AND c.claim_type = 'loan')::int AS loans"),
    trx.raw(
      "count(*) FILTER (WHERE c.status = 'pending' AND c.claim_type = 'salary_advance')::int AS advances",
    ),
    trx.raw(
      "count(*) FILTER (WHERE c.status = 'pending' AND c.claim_type NOT IN ('loan', 'salary_advance'))::int AS claims",
    ),
    trx.raw(
      "count(*) FILTER (WHERE c.status = 'approved' AND c.payment_status IS NOT NULL AND c.payment_status <> 'paid')::int AS awaiting_payout",
    ),
  );

/**
 * Payroll per month (by period start): approved net and gross pay, and the net of runs that are
 * calculated but not yet approved (shown apart, never added to approved pay). Paise text.
 */
export const payrollByMonth = (trx, org, branchIds, from, to) =>
  scoped(
    trx('payroll_runs as r')
      .join('payroll_items as i', function joinItems() {
        this.on('i.payroll_run_id', '=', 'r.id').andOn(
          'i.organization_id',
          '=',
          'r.organization_id',
        );
      })
      .join('employees as e', function joinEmployee() {
        this.on('e.id', '=', 'i.employee_id').andOn('e.organization_id', '=', 'i.organization_id');
      })
      .where('r.organization_id', org)
      .whereBetween('r.period_start', [from, to]),
    'e.branch_id',
    branchIds,
  )
    .groupBy('bucket')
    .select(
      trx.raw("to_char(r.period_start, 'YYYY-MM') AS bucket"),
      trx.raw(
        "(coalesce(sum(i.net_pay) FILTER (WHERE r.status = 'approved'), 0) * 100)::bigint::text AS net",
      ),
      trx.raw(
        "(coalesce(sum(i.gross_earnings) FILTER (WHERE r.status = 'approved'), 0) * 100)::bigint::text AS gross",
      ),
      trx.raw(
        "(coalesce(sum(i.net_pay) FILTER (WHERE r.status = 'calculated'), 0) * 100)::bigint::text AS pending_net",
      ),
      trx.raw(
        "count(DISTINCT i.employee_id) FILTER (WHERE r.status = 'approved')::int AS employees",
      ),
    );

/** One employee's last six payslips from approved payroll (newest first), net pay in paise. */
export const lastPayslips = (trx, org, employeeId) =>
  trx('payroll_items as i')
    .join('payroll_runs as r', function joinRun() {
      this.on('r.id', '=', 'i.payroll_run_id').andOn('r.organization_id', '=', 'i.organization_id');
    })
    .where({ 'i.organization_id': org, 'i.employee_id': employeeId, 'r.status': 'approved' })
    .orderBy('r.period_start', 'desc')
    .limit(6)
    .select(
      trx.raw("to_char(r.period_start, 'YYYY-MM') AS month"),
      trx.raw('(i.net_pay * 100)::bigint::text AS net'),
    );
