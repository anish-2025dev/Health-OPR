import { withTenant } from '../../../../core/db.js';
import { notFound } from '../../../../core/errors.js';
import { fillSeries, percent, resolveRange } from '../../../../core/ranges.js';
import { localParts } from '../../../../core/time.js';
import { PHARMACY_EXPIRY_WINDOW_DAYS } from '../pharmacy/index.js';
import * as repo from './role-analytics.repository.js';
import {
  byMethod,
  byShift,
  countsByStatus,
  hoursFromSeconds,
  seriesStep,
  wholeMinutes,
} from './role-analytics.rules.js';

/**
 * Role analytics of the hospital product: one read-only view per role (clinic manager, doctor,
 * nurse, pharmacist, lab technician, receptionist). Each view is computed for the caller's
 * organization and branch scope; a part of a view that needs another module's read permission is
 * computed (and returned) only when the caller holds it, so a dashboard never shows more than the
 * module pages would. The doctor view is always the caller's own doctor profile.
 */

const n = (v) => Number(v ?? 0);
const tzOf = (auth) => auth.organization?.timezone || 'Asia/Kolkata';

/** Values of `field` aligned to the range keys, null where a bucket has no row (averages). */
function aligned(keys, rows, field, map = (v) => v) {
  const byKey = new Map(rows.map((r) => [String(r.bucket), r]));
  return keys.map((k) => {
    const v = byKey.get(k)?.[field];
    return v === null || v === undefined ? null : map(v);
  });
}

/**
 * Resolves time zone, range and branch scope, then runs `fn(ctx)` in the caller's tenant
 * transaction. A branch outside the caller's scope (or another organization's) does not exist.
 */
async function inContext(db, auth, query, fn) {
  const org = auth.organizationId;
  const tz = tzOf(auth);
  const today = localParts(new Date(), tz).date;
  const r = resolveRange(query.range, today);
  return withTenant(db, org, async (trx) => {
    let branchIds = auth.branchIds;
    let branch = null;
    if (query.branchId) {
      branch = await repo.findBranch(trx, org, query.branchId);
      if (!branch || (auth.branchIds !== null && !auth.branchIds.includes(branch.id))) {
        throw notFound('Branch not found');
      }
      branchIds = [branch.id];
    }
    const head = {
      generatedAt: new Date().toISOString(),
      range: { range: r.range, bucket: r.bucket, from: r.from, to: r.to, keys: r.keys },
      branch,
    };
    return fn({ trx, org, tz, r, branchIds, head });
  });
}

/** Queue figures of a range: totals and one row per bucket. */
async function queueView(trx, org, branchIds, tz, r, doctorId = null) {
  const totals = await repo.queueTotals(trx, org, branchIds, r, doctorId);
  const rows = await repo.queueSeries(trx, org, branchIds, tz, r, doctorId);
  const filled = fillSeries(r.keys, rows, [
    'bookings',
    'seen',
    'no_shows',
    'walk_ins',
    'appointments',
  ]);
  const wait = aligned(r.keys, rows, 'avg_wait', wholeMinutes);
  const consult = aligned(r.keys, rows, 'avg_consult', wholeMinutes);
  return {
    totals: {
      bookings: n(totals?.bookings),
      seen: n(totals?.seen),
      noShows: n(totals?.no_shows),
      walkIns: n(totals?.walk_ins),
      appointments: n(totals?.appointments),
      noShowRate: percent(totals?.no_shows, n(totals?.seen) + n(totals?.no_shows)),
      averageWaitMinutes: wholeMinutes(totals?.avg_wait),
      averageConsultationMinutes: wholeMinutes(totals?.avg_consult),
    },
    series: filled.map((s, i) => ({
      key: s.key,
      bookings: s.bookings,
      seen: s.seen,
      noShows: s.no_shows,
      walkIns: s.walk_ins,
      appointments: s.appointments,
      noShowRate: percent(s.no_shows, s.seen + s.no_shows),
      averageWaitMinutes: wait[i],
      averageConsultationMinutes: consult[i],
    })),
  };
}

/** Beds, inpatients, occupancy at the end of each bucket, admissions and discharges. */
async function ipdView(trx, org, branchIds, tz, r) {
  const beds = await repo.bedsInService(trx, org, branchIds);
  const inService = n(beds?.in_service);
  const { step, last } = seriesStep(r);
  const occupancy = await repo.occupancySeries(trx, org, branchIds, tz, r, step, last);
  const flows = await repo.admissionSeries(trx, org, branchIds, tz, r);
  const occupied = aligned(r.keys, occupancy, 'occupied', Number);
  const admitted = fillSeries(r.keys, flows.admitted, ['admissions']);
  const discharged = fillSeries(r.keys, flows.discharged, ['discharges']);
  return {
    bedsInService: inService,
    occupiedNow: n(beds?.occupied),
    occupancyPercent: percent(beds?.occupied, inService),
    inpatients: n((await repo.inpatientsNow(trx, org, branchIds))?.n),
    series: r.keys.map((key, i) => ({
      key,
      occupied: occupied[i],
      occupancyPercent: occupied[i] === null ? null : percent(occupied[i], inService),
      admissions: admitted[i].admissions,
      discharges: discharged[i].discharges,
    })),
  };
}

/** Payments received per bucket and in the whole range (paise strings). */
async function collectionsView(trx, org, branchIds, tz, r) {
  const rows = await repo.collectionSeries(trx, org, branchIds, tz, r);
  const series = fillSeries(r.keys, rows, ['collected', 'payments'], { text: ['collected'] });
  const total = series.reduce((sum, s) => sum + BigInt(s.collected), 0n);
  return {
    collectedPaise: total.toString(),
    payments: series.reduce((sum, s) => sum + s.payments, 0),
    series: series.map((s) => ({
      key: s.key,
      collectedPaise: s.collected,
      payments: s.payments,
    })),
  };
}

/** Results released per bucket with their median turnaround (hours). */
async function turnaroundView(trx, org, branchIds, tz, r) {
  const rows = await repo.turnaroundSeries(trx, org, branchIds, tz, r);
  const released = fillSeries(r.keys, rows, ['released']);
  const median = aligned(r.keys, rows, 'median_seconds', hoursFromSeconds);
  const overall = await repo.turnaroundOverall(trx, org, branchIds, tz, r);
  return {
    released: released.reduce((sum, s) => sum + s.released, 0),
    medianTurnaroundHours: hoursFromSeconds(overall?.median_seconds),
    series: r.keys.map((key, i) => ({
      key,
      released: released[i].released,
      medianTurnaroundHours: median[i],
    })),
  };
}

/** GET /analytics/role/clinic: the clinic manager's (and owner's) view of the hospital. */
export function clinicView(db, auth, query) {
  const can = (p) => auth.permissions.has(p);
  return inContext(db, auth, query, async ({ trx, org, tz, r, branchIds, head }) => {
    const out = { ...head, sections: [] };
    const args = [trx, org, branchIds, tz, r];
    if (can('appointments.read')) {
      out.sections.push('queue');
      out.queue = await queueView(...args);
      out.queue.doctors = (await repo.doctorWorkload(trx, org, branchIds, r)).map((d) => ({
        doctor: d.doctor,
        seen: d.seen,
        noShows: d.no_shows,
        consultHours: Math.round(Number(d.consult_hours) * 10) / 10,
      }));
    }
    if (can('ipd.read')) {
      out.sections.push('ipd');
      out.ipd = await ipdView(...args);
    }
    if (can('billing.read')) {
      out.sections.push('billing');
      out.billing = await collectionsView(...args);
    }
    if (can('lab.read')) {
      out.sections.push('lab');
      out.lab = await turnaroundView(...args);
    }
    return out;
  });
}

/**
 * GET /analytics/role/doctor: the caller's OWN numbers. The doctor profile comes from the
 * caller's login only, so a doctor can never ask for another doctor's figures. A login without a
 * doctor profile gets `doctor: null` and nothing else.
 */
export function doctorView(db, auth, query) {
  return inContext(db, auth, query, async ({ trx, org, tz, r, head }) => {
    const doctor = await repo.findDoctorOfUser(trx, org, auth.userId);
    if (!doctor) return { ...head, doctor: null };
    const queue = await queueView(trx, org, null, tz, r, doctor.id);
    const notes = await repo.doctorNotes(trx, org, doctor.id, tz, r);
    const signed = fillSeries(r.keys, await repo.doctorSignedSeries(trx, org, doctor.id, tz, r), [
      'signed',
    ]);
    const today = await repo.queueToday(trx, org, null, tz, doctor.id);
    const out = {
      ...head,
      doctor: { id: doctor.id, name: doctor.display_name },
      queue,
      notes: {
        signed: n(notes?.signed),
        drafts: n(notes?.drafts),
        series: signed.map((s) => ({ key: s.key, signed: s.signed })),
      },
      today: {
        total: n(today?.total),
        completed: n(today?.completed),
        waiting: n(today?.waiting),
        inConsultation: n(today?.in_consultation),
        noShows: n(today?.no_shows),
      },
    };
    if (auth.permissions.has('lab.read')) {
      // Orders this doctor placed (statuses only; never result values).
      out.labOrders = countsByStatus(await repo.ordersByStatus(trx, org, null, tz, r, auth.userId));
    }
    return out;
  });
}

/** GET /analytics/role/nursing: the ward view. Counts only, never a reading's values. */
export function nursingView(db, auth, query) {
  return inContext(db, auth, query, async ({ trx, org, tz, r, branchIds, head }) => {
    const rows = await repo.readingSeries(trx, org, branchIds, tz, r);
    const series = fillSeries(r.keys, rows, ['readings', 'out_of_range']);
    const flows = await repo.admissionSeries(trx, org, branchIds, tz, r);
    const admitted = fillSeries(r.keys, flows.admitted, ['admissions']);
    const discharged = fillSeries(r.keys, flows.discharged, ['discharges']);
    return {
      ...head,
      inpatients: n((await repo.inpatientsNow(trx, org, branchIds))?.n),
      readings: series.reduce((sum, s) => sum + s.readings, 0),
      readingsOutOfRange: series.reduce((sum, s) => sum + s.out_of_range, 0),
      byShift: byShift(await repo.readingsByShift(trx, org, branchIds, tz, r)),
      series: series.map((s, i) => ({
        key: s.key,
        readings: s.readings,
        outOfRange: s.out_of_range,
        admissions: admitted[i].admissions,
        discharges: discharged[i].discharges,
      })),
    };
  });
}

/** GET /analytics/role/pharmacy: dispensing, top medicines, stock value, low stock and expiry. */
export function pharmacyView(db, auth, query) {
  return inContext(db, auth, query, async ({ trx, org, tz, r, branchIds, head }) => {
    const rows = await repo.dispenseSeries(trx, org, branchIds, tz, r);
    const series = fillSeries(r.keys, rows, ['dispenses', 'units', 'value'], { text: ['value'] });
    const stock = await repo.stockValueByForm(trx, org, branchIds, tz);
    const expiring = await repo.expiringBatches(
      trx,
      org,
      branchIds,
      tz,
      PHARMACY_EXPIRY_WINDOW_DAYS,
    );
    return {
      ...head,
      dispenses: series.reduce((sum, s) => sum + s.dispenses, 0),
      units: series.reduce((sum, s) => sum + s.units, 0),
      valuePaise: series.reduce((sum, s) => sum + BigInt(s.value), 0n).toString(),
      series: series.map((s) => ({
        key: s.key,
        dispenses: s.dispenses,
        units: s.units,
        valuePaise: s.value,
      })),
      topMedicines: (await repo.topMedicines(trx, org, branchIds, tz, r)).map((m) => ({
        name: m.name,
        strength: m.strength,
        units: m.units,
        dispenses: m.dispenses,
      })),
      stockValue: {
        totalPaise: stock.reduce((sum, s) => sum + BigInt(s.value), 0n).toString(),
        batchesWithoutCost: stock.reduce((sum, s) => sum + s.batches_without_cost, 0),
        byForm: stock.map((s) => ({ form: s.form, units: s.units, valuePaise: s.value })),
      },
      lowStock: (await repo.lowStockItems(trx, org, branchIds, tz)).map((i) => ({
        id: i.id,
        name: i.name,
        strength: i.strength,
        usable: i.usable,
        reorderLevel: i.reorder_level,
      })),
      expiryWindowDays: PHARMACY_EXPIRY_WINDOW_DAYS,
      expiring: expiring.map((b) => ({
        itemId: b.item_id,
        name: b.name,
        strength: b.strength,
        batchNo: b.batch_no,
        expiryDate: b.expiry_date,
        quantity: b.qty_on_hand,
        expired: b.expired,
      })),
    };
  });
}

/** GET /analytics/role/lab: orders by status, turnaround, workload per test, urgent waiting. */
export function labView(db, auth, query) {
  return inContext(db, auth, query, async ({ trx, org, tz, r, branchIds, head }) => {
    const args = [trx, org, branchIds, tz, r];
    const now = await repo.labNow(trx, org, branchIds, tz);
    const ordered = fillSeries(r.keys, await repo.orderSeries(...args), ['ordered', 'urgent']);
    const turnaround = await turnaroundView(...args);
    return {
      ...head,
      byStatus: countsByStatus(await repo.ordersByStatus(...args)),
      open: n(now?.open),
      urgentOpen: n(now?.urgent_open),
      releasedToday: n(now?.released_today),
      released: turnaround.released,
      medianTurnaroundHours: turnaround.medianTurnaroundHours,
      series: r.keys.map((key, i) => ({
        key,
        ordered: ordered[i].ordered,
        urgent: ordered[i].urgent,
        released: turnaround.series[i].released,
        medianTurnaroundHours: turnaround.series[i].medianTurnaroundHours,
      })),
      byTest: (await repo.workloadByTest(...args)).map((t) => ({
        test: t.name,
        kind: t.kind,
        orders: t.orders,
        open: t.open,
      })),
      urgentWaiting: (await repo.urgentWaiting(trx, org, branchIds)).map((o) => ({
        id: o.id,
        test: o.test,
        status: o.status,
        waitingMinutes: o.waiting_minutes,
      })),
    };
  });
}

/** GET /analytics/role/reception: today's front desk, bookings vs walk-ins, collections. */
export function receptionView(db, auth, query) {
  return inContext(db, auth, query, async ({ trx, org, tz, r, branchIds, head }) => {
    const queue = await queueView(trx, org, branchIds, tz, r);
    const today = await repo.queueToday(trx, org, branchIds, tz);
    const hours = resolveRange('today', r.to).keys;
    const arrivals = fillSeries(hours, await repo.arrivalsTodayByHour(trx, org, branchIds, tz), [
      'arrivals',
    ]);
    const out = {
      ...head,
      today: {
        total: n(today?.total),
        completed: n(today?.completed),
        waiting: n(today?.waiting),
        inConsultation: n(today?.in_consultation),
        noShows: n(today?.no_shows),
        arrivalsByHour: arrivals.map((a) => ({ key: a.key, arrivals: a.arrivals })),
      },
      queue,
    };
    if (auth.permissions.has('billing.read')) {
      const methods = byMethod(await repo.collectionsTodayByMethod(trx, org, branchIds, tz));
      out.collectionsToday = {
        totalPaise: methods.reduce((sum, m) => sum + BigInt(m.amountPaise), 0n).toString(),
        byMethod: methods,
      };
    }
    return out;
  });
}
