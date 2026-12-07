import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../core/validate.js';
import { withTenant } from '../../core/db.js';
import { AppError, forbidden } from '../../core/errors.js';
import { PERMISSIONS } from '../staff-access/permissions.js';
import { addDays, monthEnd } from '../../core/time.js';
import { localParts } from '../../core/time.js';
import { summarizeTasks } from '../tasks/calc.js';

/** Today in the organization's time zone (IST in India, not UTC). */
const ownerToday = (auth) =>
  localParts(new Date(), auth.organization?.timezone || 'Asia/Kolkata').date;

const P = PERMISSIONS;
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const n = (v) => Number(v ?? 0);

/**
 * Read-only analytics (Phase 12). Workforce figures need HR access (employees.read + attendance.read);
 * clinic figures need appointments.read. HR roles never see patient data here and clinic roles never
 * see salaries. Branch-scoped users see only their branches.
 */
/**
 * Owner dashboard trends (P7): six months ending with `month`, one row per month, computed in SQL.
 * Money is summed in SQL and returned as paise strings (never JS floats).
 */
export async function ownerTrends(trx, org, month) {
  const { rows } = await trx.raw(
    `
    WITH months AS (
      SELECT d::date AS start, (d + interval '1 month - 1 day')::date AS finish
      FROM generate_series((?::date - interval '5 months'), ?::date, interval '1 month') AS d
    )
    SELECT to_char(m.start, 'YYYY-MM') AS month,
      (SELECT count(*) FROM employees e WHERE e.organization_id = ?
         AND e.joining_date <= m.finish AND (e.exit_date IS NULL OR e.exit_date >= m.finish))::int AS headcount,
      (SELECT count(*) FROM employees e WHERE e.organization_id = ?
         AND e.joining_date BETWEEN m.start AND m.finish)::int AS joined,
      (SELECT count(*) FROM employees e WHERE e.organization_id = ?
         AND e.exit_date BETWEEN m.start AND m.finish)::int AS exited,
      (SELECT count(*) FROM attendance_days a WHERE a.organization_id = ?
         AND a.work_date BETWEEN m.start AND m.finish AND a.status IN ('present', 'half_day', 'reduced_hours'))::int AS present_days,
      (SELECT count(*) FROM attendance_days a WHERE a.organization_id = ?
         AND a.work_date BETWEEN m.start AND m.finish AND a.is_late)::int AS late_days,
      (SELECT coalesce(sum(l.days), 0) FROM leave_requests l WHERE l.organization_id = ?
         AND l.status = 'approved' AND l.start_date BETWEEN m.start AND m.finish)::text AS leave_days,
      (SELECT count(*) FROM tasks t WHERE t.organization_id = ?
         AND t.status = 'completed' AND t.completed_at >= m.start AND t.completed_at < m.finish + 1)::int AS tasks_completed,
      (SELECT (coalesce(sum(i.net_pay), 0) * 100)::bigint::text FROM payroll_runs r
         JOIN payroll_items i ON i.payroll_run_id = r.id AND i.organization_id = r.organization_id
         WHERE r.organization_id = ? AND r.status = 'approved'
           AND r.period_start BETWEEN m.start AND m.finish) AS net_pay_paise
    FROM months m ORDER BY m.start
    `,
    [`${month}-01`, `${month}-01`, org, org, org, org, org, org, org, org],
  );
  return rows.map((r) => ({
    month: r.month,
    headcount: r.headcount,
    joined: r.joined,
    exited: r.exited,
    presentDays: r.present_days,
    lateDays: r.late_days,
    leaveDays: Number(r.leave_days),
    tasksCompleted: r.tasks_completed,
    netPayPaise: r.net_pay_paise,
  }));
}

/** Approved payroll of `month` by department (paise strings). */
export async function payrollByDepartment(trx, org, month) {
  const rows = await trx('payroll_runs as r')
    .join('payroll_items as i', function joinItems() {
      this.on('i.payroll_run_id', 'r.id').andOn('i.organization_id', 'r.organization_id');
    })
    .join('employees as e', 'e.id', 'i.employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .where({ 'r.organization_id': org, 'r.status': 'approved' })
    .whereBetween('r.period_start', [`${month}-01`, monthEnd(month)])
    .groupBy('d.name')
    .orderBy('d.name')
    .select(
      'd.name as department',
      trx.raw('count(DISTINCT i.employee_id)::int AS employees'),
      trx.raw('(sum(i.gross_earnings) * 100)::bigint::text AS gross'),
      trx.raw('(sum(i.net_pay) * 100)::bigint::text AS net'),
    );
  return rows.map((r) => ({
    department: r.department ?? 'No department',
    employees: r.employees,
    grossPaise: r.gross,
    netPaise: r.net,
  }));
}

export function analyticsRouter({
  db,
  sections = ['workforce', 'clinic', 'owner'],
  authenticate = null,
}) {
  const router = Router();
  // Each product mounts only its own figures: Suntek-HRS `workforce` + `owner`, Suntek-OPR `clinic`.
  // A route that is not mounted answers 404, so an Ops-only deployment exposes no HR or payroll data.
  // `authenticate` runs per mounted section, so an unmounted section is a plain 404 (not a 401).
  const route = (name) => (sections.includes(name) ? router : Router());
  const auth = authenticate ? [authenticate] : [];

  route('workforce').get('/workforce', ...auth, async (req, res) => {
    if (
      !req.auth.permissions.has(P.EMPLOYEES_READ) ||
      !req.auth.permissions.has(P.ATTENDANCE_READ)
    ) {
      throw forbidden();
    }
    const { month } = validate(z.object({ month: MONTH }), req.query);
    const from = `${month}-01`;
    const to = monthEnd(month);
    const org = req.auth.organizationId;
    const scope = (q, col) =>
      req.auth.branchIds === null ? q : q.whereIn(col, req.auth.branchIds);
    const out = await withTenant(db, org, async (trx) => {
      const headcount = await scope(trx('employees').where({ organization_id: org }), 'branch_id')
        .groupBy('employment_status')
        .select('employment_status as status', trx.raw('count(*)::int AS n'));
      const joiners = await scope(
        trx('employees').where({ organization_id: org }).whereBetween('joining_date', [from, to]),
        'branch_id',
      )
        .count({ n: '*' })
        .first();
      const exits = await scope(
        trx('employees').where({ organization_id: org }).whereBetween('exit_date', [from, to]),
        'branch_id',
      )
        .count({ n: '*' })
        .first();
      const days = await scope(
        trx('attendance_days')
          .where({ organization_id: org })
          .whereBetween('work_date', [from, to]),
        'branch_id',
      ).first(
        trx.raw("count(*) FILTER (WHERE status = 'present')::int AS present"),
        trx.raw("count(*) FILTER (WHERE status = 'half_day')::int AS half_day"),
        trx.raw("count(*) FILTER (WHERE status = 'reduced_hours')::int AS reduced_hours"),
        trx.raw("count(*) FILTER (WHERE status = 'absent')::int AS absent"),
        trx.raw("count(*) FILTER (WHERE status = 'incomplete')::int AS incomplete"),
        trx.raw('count(*) FILTER (WHERE is_late)::int AS late'),
        trx.raw('coalesce(sum(overtime_minutes), 0)::int AS overtime_minutes'),
        trx.raw('coalesce(sum(worked_minutes), 0)::bigint AS worked_minutes'),
      );
      const byDepartment = await scope(
        trx('attendance_days as a')
          .join('employees as e', 'e.id', 'a.employee_id')
          .leftJoin('departments as d', 'd.id', 'e.department_id')
          .where('a.organization_id', org)
          .whereBetween('a.work_date', [from, to]),
        'a.branch_id',
      )
        .groupBy('d.name')
        .orderBy('present', 'desc')
        .select(
          trx.raw("coalesce(d.name, 'No department') AS department"),
          trx.raw(
            "count(*) FILTER (WHERE a.status IN ('present', 'half_day', 'reduced_hours'))::int AS present",
          ),
          trx.raw('count(*) FILTER (WHERE a.is_late)::int AS late'),
          trx.raw('coalesce(sum(a.overtime_minutes), 0)::int AS overtime_minutes'),
        );
      const lateTop = await scope(
        trx('attendance_days as a')
          .join('employees as e', 'e.id', 'a.employee_id')
          .where({ 'a.organization_id': org, 'a.is_late': true })
          .whereBetween('a.work_date', [from, to]),
        'a.branch_id',
      )
        .groupBy('e.id', 'e.full_name', 'e.employee_number')
        .orderBy('late', 'desc')
        .limit(10)
        .select('e.id', 'e.full_name', 'e.employee_number', trx.raw('count(*)::int AS late'));
      const leave = await scope(
        trx('leave_requests as l')
          .join('leave_types as t', 't.id', 'l.leave_type_id')
          .join('employees as e', 'e.id', 'l.employee_id')
          .where({ 'l.organization_id': org, 'l.status': 'approved' })
          .where('l.start_date', '<=', to)
          .where('l.end_date', '>=', from),
        'e.branch_id',
      )
        .groupBy('t.name')
        .orderBy('days', 'desc')
        .select(
          't.name as type',
          trx.raw('sum(l.days)::float AS days'),
          trx.raw('count(*)::int AS requests'),
        );
      const pendingLeave = await scope(
        trx('leave_requests as l')
          .join('employees as e', 'e.id', 'l.employee_id')
          .where({ 'l.organization_id': org, 'l.status': 'pending' }),
        'e.branch_id',
      )
        .count({ n: '*' })
        .first();
      return {
        month,
        headcount: Object.fromEntries(headcount.map((h) => [h.status, h.n])),
        joiners: n(joiners.n),
        exits: n(exits.n),
        attendance: {
          present: n(days.present),
          halfDay: n(days.half_day),
          reducedHours: n(days.reduced_hours),
          absent: n(days.absent),
          incomplete: n(days.incomplete),
          late: n(days.late),
          overtimeHours: Math.round(n(days.overtime_minutes) / 6) / 10,
          workedHours: Math.round(n(days.worked_minutes) / 6) / 10,
        },
        byDepartment: byDepartment.map((d) => ({
          department: d.department,
          presentDays: d.present,
          late: d.late,
          overtimeHours: Math.round(d.overtime_minutes / 6) / 10,
        })),
        mostLate: lateTop.map((e) => ({
          id: e.id,
          fullName: e.full_name,
          employeeNumber: e.employee_number,
          late: e.late,
        })),
        leaveByType: leave.map((l) => ({ type: l.type, days: l.days, requests: l.requests })),
        pendingLeaveRequests: n(pendingLeave.n),
      };
    });
    res.json(out);
  });

  route('clinic').get('/clinic', ...auth, async (req, res) => {
    if (!req.auth.permissions.has(P.APPOINTMENTS_READ)) throw forbidden();
    const q = validate(z.object({ from: DATE, to: DATE }), req.query);
    if (q.to < q.from || addDays(q.from, 366) < q.to) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Choose a range of up to one year');
    }
    const org = req.auth.organizationId;
    const scope = (x, col) =>
      req.auth.branchIds === null ? x : x.whereIn(col, req.auth.branchIds);
    const out = await withTenant(db, org, async (trx) => {
      const base = () =>
        scope(
          trx('queue_entries as q')
            .where('q.organization_id', org)
            .whereBetween('q.queue_date', [q.from, q.to]),
          'q.branch_id',
        );
      const totals = await base().first(
        trx.raw('count(*)::int AS total'),
        trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS completed"),
        trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_show"),
        trx.raw("count(*) FILTER (WHERE q.status = 'cancelled')::int AS cancelled"),
        trx.raw("count(*) FILTER (WHERE q.kind = 'walk_in')::int AS walk_ins"),
        trx.raw(
          'avg(extract(epoch FROM (q.called_at - q.checked_in_at)) / 60) FILTER (WHERE q.called_at IS NOT NULL AND q.checked_in_at IS NOT NULL) AS avg_wait',
        ),
        trx.raw(
          'avg(extract(epoch FROM (q.completed_at - q.started_at)) / 60) FILTER (WHERE q.completed_at IS NOT NULL AND q.started_at IS NOT NULL) AS avg_consult',
        ),
      );
      const daily = await base()
        .groupBy('q.queue_date')
        .orderBy('q.queue_date')
        .select(
          'q.queue_date as date',
          trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS seen"),
          trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_show"),
        );
      const bySource = await base()
        .leftJoin('appointments as a', 'a.id', 'q.appointment_id')
        .groupByRaw('1')
        .select(
          trx.raw("CASE WHEN q.kind = 'walk_in' THEN 'walk_in' ELSE a.source END AS source"),
          trx.raw('count(*)::int AS n'),
        );
      const byDoctor = await base()
        .join('doctors as d', 'd.id', 'q.doctor_id')
        .groupBy('d.id', 'd.display_name')
        .orderBy('seen', 'desc')
        .select(
          'd.display_name as doctor',
          trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS seen"),
          trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_show"),
          trx.raw(
            'avg(extract(epoch FROM (q.completed_at - q.started_at)) / 60) FILTER (WHERE q.completed_at IS NOT NULL AND q.started_at IS NOT NULL) AS avg_consult',
          ),
        );
      // Arrivals by hour of day in India time (clinics in the pilot are in IST).
      const byHour = await base()
        .whereNotNull('q.checked_in_at')
        .groupByRaw("extract(hour FROM q.checked_in_at AT TIME ZONE 'Asia/Kolkata')")
        .orderByRaw('1')
        .select(
          trx.raw("extract(hour FROM q.checked_in_at AT TIME ZONE 'Asia/Kolkata')::int AS hour"),
          trx.raw('count(*)::int AS n'),
        );
      const newPatients = await trx('patients')
        .where({ organization_id: org })
        .whereRaw("(created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ? AND ?", [q.from, q.to])
        .groupBy('registration_source')
        .select('registration_source as source', trx.raw('count(*)::int AS n'));
      const round = (v) => (v == null ? null : Math.round(Number(v)));
      const finished = n(totals.completed) + n(totals.no_show);
      return {
        from: q.from,
        to: q.to,
        totals: {
          bookings: n(totals.total),
          seen: n(totals.completed),
          noShows: n(totals.no_show),
          cancelled: n(totals.cancelled),
          walkIns: n(totals.walk_ins),
          noShowRate: finished ? Math.round((n(totals.no_show) / finished) * 1000) / 10 : null,
          averageWaitMinutes: round(totals.avg_wait),
          averageConsultationMinutes: round(totals.avg_consult),
        },
        daily: daily.map((d) => ({ date: d.date, seen: d.seen, noShows: d.no_show })),
        bySource: Object.fromEntries(bySource.map((s) => [s.source ?? 'unknown', s.n])),
        byDoctor: byDoctor.map((d) => ({
          doctor: d.doctor,
          seen: d.seen,
          noShows: d.no_show,
          averageConsultationMinutes: round(d.avg_consult),
        })),
        arrivalsByHour: byHour.map((h) => ({ hour: h.hour, arrivals: h.n })),
        newPatients: Object.fromEntries(newPatients.map((p) => [p.source, p.n])),
      };
    });
    res.json(out);
  });

  // Owner Dashboard & Organization Analytics (§11)
  route('owner').get('/owner', ...auth, async (req, res) => {
    if (!req.auth.permissions.has(P.OWNER_DASHBOARD)) throw forbidden();
    const { month } = validate(
      z.object({ month: MONTH.default(ownerToday(req.auth).slice(0, 7)) }),
      req.query,
    );
    const from = `${month}-01`;
    const to = monthEnd(month);
    const org = req.auth.organizationId;
    const today = ownerToday(req.auth);

    const out = await withTenant(db, org, async (trx) => {
      // 11.1 Employee Statistics
      const employees = await trx('employees as e')
        .leftJoin('departments as d', 'd.id', 'e.department_id')
        .where('e.organization_id', org)
        .select(
          'e.employment_status',
          'd.name as department_name',
          'e.joining_date',
          'e.exit_date',
        );

      let activeCount = 0;
      let inactiveCount = 0;
      let newRegistrationsMonth = 0;
      let exitsMonth = 0;
      const deptDist = {};

      for (const e of employees) {
        if (e.employment_status === 'active' || e.employment_status === 'on_notice')
          activeCount += 1;
        else inactiveCount += 1;

        if (e.joining_date >= from && e.joining_date <= to) newRegistrationsMonth += 1;
        if (e.exit_date && e.exit_date >= from && e.exit_date <= to) exitsMonth += 1;

        const dept = e.department_name || 'Unassigned';
        deptDist[dept] = (deptDist[dept] || 0) + 1;
      }

      // 11.2 Attendance Analytics
      const attendanceSummary = await trx('attendance_days')
        .where({ organization_id: org })
        .whereBetween('work_date', [from, to])
        .first(
          // Days worked, as in the six-month table below: present, half day, reduced hours (B06).
          trx.raw(
            "count(*) FILTER (WHERE status IN ('present', 'half_day', 'reduced_hours'))::int AS present",
          ),
          trx.raw("count(*) FILTER (WHERE status = 'absent')::int AS absent"),
          trx.raw('count(*) FILTER (WHERE is_late)::int AS late'),
          trx.raw('coalesce(sum(overtime_minutes), 0)::int AS overtime_minutes'),
        );

      // 11.3 Task Analytics: the same calculation as the Tasks page, so the numbers match (B06).
      // Open = not completed and not cancelled; waiting for review and cancelled shown apart (B15).
      const tasks = await trx('tasks')
        .where({ organization_id: org, is_archived: false })
        .select('status', 'deadline', 'priority');
      const taskSummary = summarizeTasks(tasks, today);

      // 11.4 Leave Analytics: every status, so the parts add up to the total (B16).
      const leaves = await trx('leave_requests')
        .where('organization_id', org)
        .select('status', 'days');
      const leaveCount = (status) => leaves.filter((l) => l.status === status).length;

      // 11.5 Financial Analytics
      const claims = await trx('employee_claims')
        .where('organization_id', org)
        .select(
          'claim_type',
          'status',
          'approved_amount',
          'repaid_amount',
          'requested_amount',
          'payment_status',
        );
      // Loans and advances for the owner (owner decision 2026-11-21: owners watch, HR approves).
      const lending = {
        loan: { awaitingPayout: 0, awaitingPayoutAmount: 0n, paidOut: 0n, outstanding: 0n },
        salary_advance: {
          awaitingPayout: 0,
          awaitingPayoutAmount: 0n,
          paidOut: 0n,
          outstanding: 0n,
        },
      };
      for (const c of claims) {
        const l = lending[c.claim_type];
        if (!l || c.status !== 'approved') continue;
        const amount = BigInt(c.approved_amount || 0);
        if (c.payment_status === 'paid') {
          l.paidOut += amount;
          const rep = BigInt(c.repaid_amount || 0);
          l.outstanding += amount > rep ? amount - rep : 0n;
        } else if (c.payment_status) {
          l.awaitingPayout += 1;
          l.awaitingPayoutAmount += amount;
        }
      }
      // Payroll deductions count in their payroll month; manual repayments when they were recorded.
      const recovered = await trx('claim_repayments')
        .where({ organization_id: org })
        .first(
          trx.raw(
            "coalesce(sum(amount) FILTER (WHERE source = 'payroll' AND period_start BETWEEN ? AND ?), 0)::text AS payroll",
            [from, to],
          ),
          trx.raw(
            "coalesce(sum(amount) FILTER (WHERE source = 'manual' AND created_at >= ?::date AND created_at < ?::date + 1), 0)::text AS manual",
            [from, to],
          ),
        );
      const presentLending = (l) => ({
        awaitingPayout: l.awaitingPayout,
        awaitingPayoutAmount: l.awaitingPayoutAmount.toString(),
        paidOutAmount: l.paidOut.toString(),
        outstandingAmount: l.outstanding.toString(),
      });
      let totalClaims = claims.length;
      let approvedLoansCount = 0;
      let totalApprovedLoanAmount = 0n;
      let totalOutstandingLoanAmount = 0n;
      let pendingClaimsCount = 0;
      for (const c of claims) {
        if (c.status === 'pending') pendingClaimsCount += 1;
        if (c.claim_type === 'loan' && c.status === 'approved') {
          approvedLoansCount += 1;
          const app = BigInt(c.approved_amount || 0);
          const rep = BigInt(c.repaid_amount || 0);
          totalApprovedLoanAmount += app;
          totalOutstandingLoanAmount += app > rep ? app - rep : 0n;
        }
      }

      // 11.6 Payroll Analytics: approved runs whose period starts in this month. Amounts are
      // numeric rupees; they are summed in SQL and returned as paise strings (no JS floats).
      const payroll = await trx('payroll_runs as r')
        .leftJoin('payroll_items as i', function joinItems() {
          this.on('i.payroll_run_id', 'r.id').andOn('i.organization_id', 'r.organization_id');
        })
        .where('r.organization_id', org)
        .whereBetween('r.period_start', [from, to])
        .first(
          trx.raw('count(DISTINCT r.id)::int AS runs'),
          trx.raw(
            "count(DISTINCT r.id) FILTER (WHERE r.status = 'approved')::int AS approved_runs",
          ),
          trx.raw(
            "(coalesce(sum(i.gross_earnings) FILTER (WHERE r.status = 'approved'), 0) * 100)::bigint::text AS gross",
          ),
          trx.raw(
            "(coalesce(sum(i.net_pay) FILTER (WHERE r.status = 'approved'), 0) * 100)::bigint::text AS net",
          ),
          // A calculated run waiting for approval (shown apart, never added to approved pay).
          trx.raw(
            "(coalesce(sum(i.net_pay) FILTER (WHERE r.status = 'calculated'), 0) * 100)::bigint::text AS pending_net",
          ),
          trx.raw(
            "(coalesce(sum(i.gross_earnings) FILTER (WHERE r.status = 'calculated'), 0) * 100)::bigint::text AS pending_gross",
          ),
          trx.raw(
            "(coalesce(sum(i.total_deductions) FILTER (WHERE r.status = 'approved'), 0) * 100)::bigint::text AS deductions",
          ),
        );

      return {
        month,
        employeeStats: {
          total: employees.length,
          active: activeCount,
          inactive: inactiveCount,
          newRegistrationsMonth,
          exitsMonth,
          departmentDistribution: deptDist,
        },
        attendanceAnalytics: {
          presentDays: n(attendanceSummary?.present),
          absentDays: n(attendanceSummary?.absent),
          lateDays: n(attendanceSummary?.late),
          overtimeHours: Math.round(n(attendanceSummary?.overtime_minutes) / 6) / 10,
        },
        taskAnalytics: {
          total: taskSummary.total,
          completed: taskSummary.completed,
          pending: taskSummary.pending + taskSummary.inProgress + taskSummary.onHold,
          inReview: taskSummary.inReview,
          cancelled: taskSummary.cancelled,
          overdue: taskSummary.overdue,
        },
        leaveAnalytics: {
          total: leaves.length,
          approved: leaveCount('approved'),
          rejected: leaveCount('rejected'),
          pending: leaveCount('pending'),
          cancelled: leaveCount('cancelled'),
        },
        financialAnalytics: {
          totalClaims,
          pendingClaims: pendingClaimsCount,
          approvedLoansCount,
          totalApprovedLoanAmount: totalApprovedLoanAmount.toString(),
          totalOutstandingLoanAmount: totalOutstandingLoanAmount.toString(),
          loans: presentLending(lending.loan),
          advances: presentLending(lending.salary_advance),
          // Paise recovered in the selected month (payroll deductions and manual repayments).
          recoveredThisMonth: {
            payroll: recovered?.payroll ?? '0',
            manual: recovered?.manual ?? '0',
          },
        },
        payrollAnalytics: {
          runsCount: n(payroll?.runs),
          approvedRunsCount: n(payroll?.approved_runs),
          totalGrossPaise: payroll?.gross ?? '0',
          totalNetPaise: payroll?.net ?? '0',
          totalDeductionsPaise: payroll?.deductions ?? '0',
          awaitingApproval: {
            grossPaise: payroll?.pending_gross ?? '0',
            netPaise: payroll?.pending_net ?? '0',
          },
          byDepartment: await payrollByDepartment(trx, org, month),
        },
        // Six months ending with the selected month.
        trends: await ownerTrends(trx, org, month),
      };
    });

    res.json(out);
  });

  return router;
}
