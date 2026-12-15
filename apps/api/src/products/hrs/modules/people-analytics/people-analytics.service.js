import { withTenant } from '../../../../core/db.js';
import { notFound } from '../../../../core/errors.js';
import { fillSeries, percent, resolveRange } from '../../../../core/ranges.js';
import { localParts } from '../../../../core/time.js';
import { balancesFor, employeeRow, leaveSettings } from '../hr-leave/service.js';
import { leaveYearOf } from '../hr-leave/calc.js';
import * as repo from './people-analytics.repository.js';

/**
 * HR and employee self-service analytics (Suntek-HRS), read-only. The HR view covers the caller's
 * branch scope; payroll and claims parts need payroll.read and claims.read. The self-service view
 * is the signed-in employee's own records only.
 */

/**
 * Payroll totals follow the payroll scope (owner decision 2026-12-09): the view's branches, narrowed
 * to the branches whose payroll the user may see. An organization-wide HR role never widens payroll.
 */
const payrollBranches = (branchIds, auth) => {
  const scope = auth.payrollBranchIds ?? [];
  if (auth.payrollBranchIds === null) return branchIds;
  return branchIds === null ? scope : branchIds.filter((b) => scope.includes(b));
};

const tzOf = (auth) => auth.organization?.timezone || 'Asia/Kolkata';

/**
 * Attendance rate in percent: days worked of the days someone was expected (worked, absent or
 * left incomplete). Leave, week-offs and holidays are not expected days. Null when none.
 */
export const attendanceRate = (m) => percent(m.worked, m.worked + m.absent + m.incomplete);

const monthRow = (m) => ({
  month: m.key,
  worked: m.worked,
  absent: m.absent,
  incomplete: m.incomplete,
  onLeave: m.on_leave,
  late: m.late,
  attendanceRate: attendanceRate(m),
});

const ATTENDANCE_FIELDS = ['worked', 'absent', 'incomplete', 'on_leave', 'late'];

/** GET /analytics/role/hr */
export async function hrView(db, auth, query) {
  const org = auth.organizationId;
  const today = localParts(new Date(), tzOf(auth)).date;
  const r = resolveRange('6m', today);
  const can = (p) => auth.permissions.has(p);
  return withTenant(db, org, async (trx) => {
    let branchIds = auth.branchIds;
    let branch = null;
    if (query.branchId) {
      branch = await trx('branches')
        .where({ organization_id: org, id: query.branchId })
        .first('id', 'name');
      if (!branch || (auth.branchIds !== null && !auth.branchIds.includes(branch.id))) {
        throw notFound('Branch not found');
      }
      branchIds = [branch.id];
    }
    const status = await repo.headcountByStatus(trx, org, branchIds);
    const months = fillSeries(
      r.keys,
      await repo.attendanceByMonth(trx, org, branchIds, r.from, r.to),
      ATTENDANCE_FIELDS,
    );
    const out = {
      generatedAt: new Date().toISOString(),
      range: { range: r.range, bucket: r.bucket, from: r.from, to: r.to, keys: r.keys },
      branch,
      today: { date: today, ...(await repo.today(trx, org, branchIds, today)) },
      headcount: {
        byStatus: Object.fromEntries(status.map((s) => [s.status, s.n])),
        working: status
          .filter((s) => ['active', 'on_notice'].includes(s.status))
          .reduce((sum, s) => sum + s.n, 0),
        byDepartment: (await repo.headcountByDepartment(trx, org, branchIds)).map((d) => ({
          department: d.department,
          employees: d.n,
        })),
      },
      months: months.map(monthRow),
      leaveByType: (await repo.leaveByType(trx, org, branchIds, r.from, r.to)).map((l) => ({
        type: l.type,
        days: Number(l.days),
        requests: l.requests,
      })),
      pending: await repo.pendingHr(trx, org, branchIds),
    };
    if (can('claims.read')) {
      const c = await repo.pendingClaims(trx, org, branchIds);
      out.pending.loans = c?.loans ?? 0;
      out.pending.advances = c?.advances ?? 0;
      out.pending.claims = c?.claims ?? 0;
      out.pending.awaitingPayout = c?.awaiting_payout ?? 0;
    }
    if (can('payroll.read')) {
      const pay = fillSeries(
        r.keys,
        await repo.payrollByMonth(trx, org, payrollBranches(branchIds, auth), r.from, r.to),
        ['net', 'gross', 'pending_net', 'employees'],
        { text: ['net', 'gross', 'pending_net'] },
      );
      out.payroll = pay.map((p) => ({
        month: p.key,
        netPaise: p.net,
        grossPaise: p.gross,
        awaitingApprovalNetPaise: p.pending_net,
        employees: p.employees,
      }));
    }
    return out;
  });
}

/** GET /me/analytics: the signed-in employee's own attendance, leave balance and payslips. */
export async function selfView(db, auth) {
  const org = auth.organizationId;
  const employeeId = auth.employee.id;
  const today = localParts(new Date(), tzOf(auth)).date;
  const r = resolveRange('6m', today);
  return withTenant(db, org, async (trx) => {
    const months = fillSeries(
      r.keys,
      await repo.attendanceByMonth(trx, org, null, r.from, r.to, employeeId),
      ATTENDANCE_FIELDS,
    );
    const settings = await leaveSettings(trx, org);
    const employee = await employeeRow(trx, org, employeeId);
    const year = leaveYearOf(today, settings.startMonth);
    const balances = await balancesFor(trx, { organizationId: org, employee, year, settings });
    const payslips = await repo.lastPayslips(trx, org, employeeId);
    const thisMonth = monthRow(months[months.length - 1]);
    return {
      generatedAt: new Date().toISOString(),
      today,
      thisMonth: {
        ...thisMonth,
        expected: thisMonth.worked + thisMonth.absent + thisMonth.incomplete,
      },
      months: months.map(monthRow),
      leave: {
        year,
        balances: balances.map((b) => ({
          type: b.type.name,
          available: b.available,
          used: b.used,
          pending: b.pending,
        })),
      },
      payslips: payslips.reverse().map((p) => ({ month: p.month, netPaise: p.net })),
    };
  });
}

/**
 * GET /analytics/money/payroll (owner decision D2, 2026-12-15): payroll totals per month for the
 * caller's branch scope, the last 6 months. Totals only: no one's salary.
 */
export async function payrollMoney(db, auth) {
  const org = auth.organizationId;
  const r = resolveRange('6m', localParts(new Date(), tzOf(auth)).date);
  return withTenant(db, org, async (trx) => {
    const pay = fillSeries(
      r.keys,
      await repo.payrollByMonth(trx, org, auth.branchIds, r.from, r.to),
      ['net', 'gross', 'pending_net', 'employees'],
      { text: ['net', 'gross', 'pending_net'] },
    );
    return {
      generatedAt: new Date().toISOString(),
      months: pay.map((p) => ({
        month: p.key,
        netPaise: p.net,
        grossPaise: p.gross,
        awaitingApprovalNetPaise: p.pending_net,
        employees: p.employees,
      })),
    };
  });
}
