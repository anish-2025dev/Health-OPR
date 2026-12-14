import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../../../core/validate.js';
import { withTenant } from '../../../../core/db.js';
import { AppError, forbidden } from '../../../../core/errors.js';
import { PERMISSIONS } from '../../../../shared/staff-access/permissions.js';
import { addDays } from '../../../../core/time.js';

const P = PERMISSIONS;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const n = (v) => Number(v ?? 0);

/**
 * Suntek-OPR clinic analytics (Phase 12; moved from shared `analytics` in plan M2c, C3). The URL is
 * unchanged: `/analytics/clinic` needs appointments.read. Clinic roles never see salaries here.
 * Branch-scoped users see only their branches.
 */
export function clinicAnalyticsRouter({ db, authenticate = null }) {
  const router = Router();
  const auth = authenticate ? [authenticate] : [];

  router.get('/clinic', ...auth, async (req, res) => {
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

  return router;
}
