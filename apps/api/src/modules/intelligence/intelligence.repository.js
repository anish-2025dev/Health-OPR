/**
 * Read-only aggregates for the hospital intelligence dashboard (HMS P8). SQL only: one aggregate
 * query per figure group, each filtered on organization_id and the caller's branch scope, run
 * inside the caller's withTenant transaction (RLS is the second layer).
 *
 * `branchIds` is the effective branch scope (null = every branch of the organization).
 * "Today" and "this month" are branch-local: each row is compared with
 * (now() AT TIME ZONE br.timezone)::date of its own branch, written inline because the raw-SQL
 * scanner rejects any interpolation. Period dates `from`/`to` are calendar dates (bindings).
 * Money is summed in SQL and returned as paise text: (sum * 100)::bigint::text (never JS floats).
 */
const branchOf = (from) =>
  function joinBranch() {
    this.on('br.id', '=', `${from}.branch_id`).andOn(
      'br.organization_id',
      '=',
      `${from}.organization_id`,
    );
  };

const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

// --------------------------------------------------------------------------------------- IPD
/** Beds of active wards by status. */
export const bedCounts = (trx, org, branchIds) =>
  scoped(
    trx('beds as b')
      .join('wards as w', function joinWard() {
        this.on('w.id', '=', 'b.ward_id').andOn('w.organization_id', '=', 'b.organization_id');
      })
      .where({ 'b.organization_id': org, 'w.status': 'active' }),
    'b.branch_id',
    branchIds,
  ).first(
    trx.raw('count(*)::int AS total'),
    trx.raw("count(*) FILTER (WHERE b.status = 'occupied')::int AS occupied"),
    trx.raw("count(*) FILTER (WHERE b.status = 'available')::int AS available"),
    trx.raw("count(*) FILTER (WHERE b.status = 'maintenance')::int AS maintenance"),
  );

/**
 * Admissions (a transfer keeps the original admitted_at on a new row, so only rows without
 * transferred_from_id are new admissions), discharges, current inpatients and the average length
 * of stay of stays discharged in the period (seconds).
 */
export const admissionFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('ipd_admissions as a')
      .join('branches as br', branchOf('a'))
      .where('a.organization_id', org),
    'a.branch_id',
    branchIds,
  ).first(
    trx.raw("count(*) FILTER (WHERE a.status = 'admitted')::int AS inpatients"),
    trx.raw(
      `count(*) FILTER (WHERE a.transferred_from_id IS NULL
         AND (a.admitted_at AT TIME ZONE br.timezone)::date = (now() AT TIME ZONE br.timezone)::date)::int
         AS admissions_today`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE a.status = 'discharged'
         AND (a.discharged_at AT TIME ZONE br.timezone)::date = (now() AT TIME ZONE br.timezone)::date)::int
         AS discharges_today`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE a.transferred_from_id IS NULL
         AND (a.admitted_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date)::int
         AS admissions_in_period`,
      [from, to],
    ),
    trx.raw(
      `count(*) FILTER (WHERE a.status = 'discharged'
         AND (a.discharged_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date)::int
         AS discharges_in_period`,
      [from, to],
    ),
    trx.raw(
      `avg(extract(epoch FROM (a.discharged_at - a.admitted_at))) FILTER (WHERE a.status = 'discharged'
         AND (a.discharged_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date)
         AS stay_seconds`,
      [from, to],
    ),
  );

// ------------------------------------------------------------------------------- diagnostics
/** Open orders now, orders today, and the median ordered -> released time in the period. */
export const diagnosticFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('diagnostic_orders as o')
      .join('branches as br', branchOf('o'))
      .where('o.organization_id', org),
    'o.branch_id',
    branchIds,
  ).first(
    trx.raw(
      "count(*) FILTER (WHERE o.status IN ('ordered', 'sample_collected', 'in_progress', 'resulted'))::int AS pending",
    ),
    trx.raw(
      `count(*) FILTER (WHERE o.status IN ('ordered', 'sample_collected', 'in_progress', 'resulted')
         AND o.priority = 'urgent')::int AS pending_urgent`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE (o.ordered_at AT TIME ZONE br.timezone)::date
         = (now() AT TIME ZONE br.timezone)::date)::int AS ordered_today`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE o.status = 'released'
         AND (o.released_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date)::int
         AS released_in_period`,
      [from, to],
    ),
    trx.raw(
      `percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (o.released_at - o.ordered_at)))
         FILTER (WHERE o.status = 'released'
           AND (o.released_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date)
         AS median_turnaround_seconds`,
      [from, to],
    ),
  );

/** Orders placed in the period, by their current status. */
export const diagnosticsByStatus = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('diagnostic_orders as o')
      .join('branches as br', branchOf('o'))
      .where('o.organization_id', org)
      .whereRaw('(o.ordered_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date', [
        from,
        to,
      ]),
    'o.branch_id',
    branchIds,
  )
    .groupBy('o.status')
    .select('o.status', trx.raw('count(*)::int AS n'));

// ----------------------------------------------------------------------------------- billing
/** Billed (finalized) amounts by day window and what is still to collect, in paise. */
export const billFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('patient_bills as pb')
      .join('branches as br', branchOf('pb'))
      .where('pb.organization_id', org),
    'pb.branch_id',
    branchIds,
  ).first(
    trx.raw(
      `(coalesce(sum(pb.total_amount) FILTER (WHERE pb.status IN ('finalized', 'partially_paid', 'paid')
         AND (pb.finalized_at AT TIME ZONE br.timezone)::date = (now() AT TIME ZONE br.timezone)::date), 0)
         * 100)::bigint::text AS billed_today`,
    ),
    trx.raw(
      `(coalesce(sum(pb.total_amount) FILTER (WHERE pb.status IN ('finalized', 'partially_paid', 'paid')
         AND (pb.finalized_at AT TIME ZONE br.timezone)::date
           BETWEEN date_trunc('month', now() AT TIME ZONE br.timezone)::date
           AND (now() AT TIME ZONE br.timezone)::date), 0) * 100)::bigint::text AS billed_month`,
    ),
    trx.raw(
      `(coalesce(sum(pb.total_amount) FILTER (WHERE pb.status IN ('finalized', 'partially_paid', 'paid')
         AND (pb.finalized_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date), 0)
         * 100)::bigint::text AS billed_period`,
      [from, to],
    ),
    trx.raw(
      `(coalesce(sum(pb.total_amount - pb.paid_amount)
         FILTER (WHERE pb.status IN ('finalized', 'partially_paid')), 0) * 100)::bigint::text AS outstanding`,
    ),
    trx.raw(
      "count(*) FILTER (WHERE pb.status IN ('finalized', 'partially_paid'))::int AS outstanding_bills",
    ),
    trx.raw("count(*) FILTER (WHERE pb.status = 'draft')::int AS open_drafts"),
  );

/** Payments received (collected) by day window, in paise. */
export const paymentFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('bill_payments as p').join('branches as br', branchOf('p')).where('p.organization_id', org),
    'p.branch_id',
    branchIds,
  ).first(
    trx.raw(
      `(coalesce(sum(p.amount) FILTER (WHERE (p.received_at AT TIME ZONE br.timezone)::date
         = (now() AT TIME ZONE br.timezone)::date), 0) * 100)::bigint::text AS collected_today`,
    ),
    trx.raw(
      `(coalesce(sum(p.amount) FILTER (WHERE (p.received_at AT TIME ZONE br.timezone)::date
         BETWEEN date_trunc('month', now() AT TIME ZONE br.timezone)::date
         AND (now() AT TIME ZONE br.timezone)::date), 0) * 100)::bigint::text AS collected_month`,
    ),
    trx.raw(
      `(coalesce(sum(p.amount) FILTER (WHERE (p.received_at AT TIME ZONE br.timezone)::date
         BETWEEN ?::date AND ?::date), 0) * 100)::bigint::text AS collected_period`,
      [from, to],
    ),
  );

/** Billed amount of the period by bill line category (finalized bills), in paise. */
export const billedByCategory = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('bill_line_items as l')
      .join('patient_bills as pb', function joinBill() {
        this.on('pb.id', '=', 'l.bill_id').andOn('pb.organization_id', '=', 'l.organization_id');
      })
      .join('branches as br', branchOf('pb'))
      .where('l.organization_id', org)
      .whereIn('pb.status', ['finalized', 'partially_paid', 'paid'])
      .whereRaw('(pb.finalized_at AT TIME ZONE br.timezone)::date BETWEEN ?::date AND ?::date', [
        from,
        to,
      ]),
    'pb.branch_id',
    branchIds,
  )
    .groupBy('l.category')
    .orderBy('l.category')
    .select(
      'l.category',
      trx.raw('count(*)::int AS lines'),
      trx.raw('(sum(l.line_total) * 100)::bigint::text AS amount'),
    );

// ---------------------------------------------------------------------------------- pharmacy
/**
 * Active items whose usable (unexpired) stock is below the reorder level, and those with none,
 * with the same definition as the pharmacy alerts.
 */
export const stockFigures = (trx, org, branchIds) =>
  scoped(
    trx('inventory_items as i')
      .join('branches as br', branchOf('i'))
      .joinRaw(
        `CROSS JOIN LATERAL (
           SELECT coalesce(sum(b.qty_on_hand), 0)::int AS usable FROM inventory_batches b
           WHERE b.organization_id = i.organization_id AND b.item_id = i.id
             AND b.expiry_date > (now() AT TIME ZONE br.timezone)::date
         ) AS s`,
      )
      .where({ 'i.organization_id': org, 'i.active': true }),
    'i.branch_id',
    branchIds,
  ).first(
    trx.raw('count(*) FILTER (WHERE s.usable < i.reorder_level)::int AS low_stock'),
    trx.raw('count(*) FILTER (WHERE s.usable = 0)::int AS out_of_stock'),
  );

/** Batches with stock that expire within `days` (not yet expired), and expired ones on the shelf. */
export const batchFigures = (trx, org, branchIds, days) =>
  scoped(
    trx('inventory_batches as b')
      .join('branches as br', branchOf('b'))
      .where('b.organization_id', org)
      .where('b.qty_on_hand', '>', 0),
    'b.branch_id',
    branchIds,
  ).first(
    trx.raw(
      `count(*) FILTER (WHERE b.expiry_date > (now() AT TIME ZONE br.timezone)::date
         AND b.expiry_date <= (now() AT TIME ZONE br.timezone)::date + ?::int)::int AS expiring`,
      [days],
    ),
    trx.raw(
      'count(*) FILTER (WHERE b.expiry_date <= (now() AT TIME ZONE br.timezone)::date)::int AS expired',
    ),
    trx.raw(
      'coalesce(sum(b.qty_on_hand) FILTER (WHERE b.expiry_date <= (now() AT TIME ZONE br.timezone)::date), 0)::int AS expired_units',
    ),
  );

export const dispenseFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('pharmacy_dispenses as d')
      .join('branches as br', branchOf('d'))
      .where('d.organization_id', org),
    'd.branch_id',
    branchIds,
  ).first(
    trx.raw(
      `count(*) FILTER (WHERE (d.dispensed_at AT TIME ZONE br.timezone)::date
         = (now() AT TIME ZONE br.timezone)::date)::int AS today`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE (d.dispensed_at AT TIME ZONE br.timezone)::date
         BETWEEN ?::date AND ?::date)::int AS in_period`,
      [from, to],
    ),
  );

// ----------------------------------------------------------------------------------- nursing
/**
 * Current readings (not replaced by a correction) of the last `hours` hours, and how many of
 * them have at least one vital outside the organization's alert range (`vital_alert_ranges`).
 * Counts only: no values leave the database.
 */
export const nursingFigures = (trx, org, branchIds, hours) =>
  scoped(
    trx('nursing_observations as o')
      .joinRaw(
        `CROSS JOIN LATERAL (
           SELECT count(*) AS n
           FROM (VALUES ('temperature', o.temperature_c::numeric), ('pulse', o.pulse_bpm::numeric),
                        ('resp_rate', o.resp_rate::numeric), ('bp_systolic', o.bp_systolic::numeric),
                        ('bp_diastolic', o.bp_diastolic::numeric), ('spo2', o.spo2_pct::numeric),
                        ('pain_score', o.pain_score::numeric),
                        ('blood_sugar', o.blood_sugar_mg_dl::numeric)) AS v (vital, value)
           JOIN vital_alert_ranges r ON r.organization_id = o.organization_id AND r.vital = v.vital
           WHERE v.value < r.low OR v.value > r.high
         ) AS f`,
      )
      .where('o.organization_id', org)
      .whereRaw('o.recorded_at >= now() - make_interval(hours => ?::int)', [hours])
      .whereNotExists(function notReplaced() {
        this.select(trx.raw('1'))
          .from('nursing_observations as c')
          .where('c.organization_id', org)
          .whereRaw('c.corrects_id = o.id');
      }),
    'o.branch_id',
    branchIds,
  ).first(
    trx.raw('count(*)::int AS readings'),
    trx.raw('count(*) FILTER (WHERE f.n > 0)::int AS out_of_range'),
    trx.raw('count(DISTINCT o.patient_id) FILTER (WHERE f.n > 0)::int AS patients_out_of_range'),
  );

// ---------------------------------------------------------------------------------- clinical
export const clinicalFigures = (trx, org, branchIds, { from, to }) =>
  scoped(
    trx('clinical_notes as n')
      .join('branches as br', branchOf('n'))
      .where('n.organization_id', org),
    'n.branch_id',
    branchIds,
  ).first(
    trx.raw(
      `count(*) FILTER (WHERE n.status = 'signed' AND (n.signed_at AT TIME ZONE br.timezone)::date
         = (now() AT TIME ZONE br.timezone)::date)::int AS signed_today`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE n.status = 'signed' AND (n.signed_at AT TIME ZONE br.timezone)::date
         BETWEEN ?::date AND ?::date)::int AS signed_in_period`,
      [from, to],
    ),
    trx.raw("count(*) FILTER (WHERE n.status = 'draft')::int AS drafts"),
  );
