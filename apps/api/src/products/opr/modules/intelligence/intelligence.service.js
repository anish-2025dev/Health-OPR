import { withTenant } from '../../../../core/db.js';
import { AppError, notFound } from '../../../../core/errors.js';
import { localParts } from '../../../../core/time.js';
import { PHARMACY_EXPIRY_WINDOW_DAYS } from '../pharmacy/index.js';
import * as repo from './intelligence.repository.js';
import {
  NURSING_WINDOW_HOURS,
  countsByStatus,
  daysFromSeconds,
  hoursFromSeconds,
  occupancyPercent,
  paise,
  resolvePeriod,
  sectionsFor,
} from './intelligence.rules.js';

const n = (v) => Number(v ?? 0);

/**
 * The hospital intelligence dashboard (HMS P8): read-only aggregates of beds, admissions,
 * diagnostics, billing, pharmacy, nursing and consultations for the caller's organization and
 * branch scope. A section is computed (and returned) only when the caller holds that module's
 * read permission; the route itself needs intelligence.read.
 */
export async function intelligence(db, auth, query) {
  const org = auth.organizationId;
  const today = localParts(new Date(), auth.organization?.timezone || 'Asia/Kolkata').date;
  const period = resolvePeriod(query, today);
  if (period.problem) throw new AppError(400, 'VALIDATION_ERROR', period.problem);
  const sections = sectionsFor(auth.permissions);

  return withTenant(db, org, async (trx) => {
    let branchIds = auth.branchIds;
    let branch = null;
    if (query.branchId) {
      branch = await repo.findBranch(trx, org, query.branchId);
      // Another organization's branch, or one outside the caller's scope, does not exist here.
      if (!branch || (auth.branchIds !== null && !auth.branchIds.includes(branch.id))) {
        throw notFound('Branch not found');
      }
      branchIds = [branch.id];
    }
    const out = {
      generatedAt: new Date().toISOString(),
      period: { from: period.from, to: period.to, days: period.days },
      branch,
      sections,
    };
    const args = [trx, org, branchIds];

    if (sections.includes('ipd')) {
      const beds = await repo.bedCounts(...args);
      const a = await repo.admissionFigures(...args, period);
      const bedTotals = {
        total: n(beds?.total),
        occupied: n(beds?.occupied),
        available: n(beds?.available),
        maintenance: n(beds?.maintenance),
      };
      out.ipd = {
        beds: { ...bedTotals, occupancyPercent: occupancyPercent(bedTotals) },
        inpatients: n(a.inpatients),
        admissionsToday: n(a.admissions_today),
        dischargesToday: n(a.discharges_today),
        admissionsInPeriod: n(a.admissions_in_period),
        dischargesInPeriod: n(a.discharges_in_period),
        averageLengthOfStayDays: daysFromSeconds(a.stay_seconds),
      };
    }

    if (sections.includes('diagnostics')) {
      const d = await repo.diagnosticFigures(...args, period);
      out.diagnostics = {
        pending: n(d.pending),
        pendingUrgent: n(d.pending_urgent),
        orderedToday: n(d.ordered_today),
        byStatus: countsByStatus(await repo.diagnosticsByStatus(...args, period)),
        releasedInPeriod: n(d.released_in_period),
        medianTurnaroundHours: hoursFromSeconds(d.median_turnaround_seconds),
      };
    }

    if (sections.includes('billing')) {
      const b = await repo.billFigures(...args, period);
      const p = await repo.paymentFigures(...args, period);
      const byCategory = await repo.billedByCategory(...args, period);
      out.billing = {
        today: { billedPaise: paise(b.billed_today), collectedPaise: paise(p.collected_today) },
        monthToDate: {
          billedPaise: paise(b.billed_month),
          collectedPaise: paise(p.collected_month),
        },
        period: { billedPaise: paise(b.billed_period), collectedPaise: paise(p.collected_period) },
        outstandingPaise: paise(b.outstanding),
        outstandingBills: n(b.outstanding_bills),
        openDraftBills: n(b.open_drafts),
        byCategory: byCategory.map((c) => ({
          category: c.category,
          lines: c.lines,
          billedPaise: paise(c.amount),
        })),
      };
    }

    if (sections.includes('pharmacy')) {
      const s = await repo.stockFigures(...args);
      const bt = await repo.batchFigures(...args, PHARMACY_EXPIRY_WINDOW_DAYS);
      const d = await repo.dispenseFigures(...args, period);
      out.pharmacy = {
        lowStockItems: n(s?.low_stock),
        outOfStockItems: n(s?.out_of_stock),
        expiryWindowDays: PHARMACY_EXPIRY_WINDOW_DAYS,
        batchesExpiringSoon: n(bt?.expiring),
        expiredBatchesOnShelf: n(bt?.expired),
        expiredUnitsOnShelf: n(bt?.expired_units),
        dispensesToday: n(d.today),
        dispensesInPeriod: n(d.in_period),
      };
    }

    if (sections.includes('nursing')) {
      const r = await repo.nursingFigures(...args, NURSING_WINDOW_HOURS);
      out.nursing = {
        windowHours: NURSING_WINDOW_HOURS,
        readings: n(r.readings),
        readingsOutOfRange: n(r.out_of_range),
        patientsOutOfRange: n(r.patients_out_of_range),
      };
    }

    if (sections.includes('clinical')) {
      const c = await repo.clinicalFigures(...args, period);
      out.clinical = {
        signedToday: n(c.signed_today),
        signedInPeriod: n(c.signed_in_period),
        draftsPending: n(c.drafts),
      };
    }
    return out;
  });
}

/**
 * GET /analytics/money/hospital (owner decision D2, 2026-12-15): collections and outstanding bills
 * as totals for the caller's branch scope. No patient or bill detail.
 */
export async function hospitalMoney(db, auth) {
  const org = auth.organizationId;
  const today = localParts(new Date(), auth.organization?.timezone || 'Asia/Kolkata').date;
  const period = resolvePeriod({}, today);
  return withTenant(db, org, async (trx) => {
    const args = [trx, org, auth.branchIds];
    const b = await repo.billFigures(...args, period);
    const p = await repo.paymentFigures(...args, period);
    return {
      generatedAt: new Date().toISOString(),
      period: { from: period.from, to: period.to, days: period.days },
      collected: {
        todayPaise: paise(p.collected_today),
        monthToDatePaise: paise(p.collected_month),
        periodPaise: paise(p.collected_period),
      },
      outstandingPaise: paise(b.outstanding),
      outstandingBills: n(b.outstanding_bills),
    };
  });
}
