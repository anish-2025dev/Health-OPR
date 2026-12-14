/**
 * Read-only aggregates for the role analytics dashboards of the hospital product. SQL only: one
 * aggregate query per figure group (no per-row queries), each filtered on organization_id and the
 * caller's branch scope, run inside the caller's withTenant transaction (RLS is the second layer).
 *
 * Arguments shared by every function:
 * - `org`: the caller's organization id; `branchIds`: the effective branch scope (null = every
 *   branch of the organization);
 * - `r`: a range from core/ranges.js ({ from, to, format, bucket }); `tz`: the organization's time
 *   zone. Buckets are `to_char(<timestamp> AT TIME ZONE tz, r.format)`; column names are passed as
 *   `??` identifier bindings and every value as a `?` binding (no interpolation in raw SQL).
 * Money is summed in SQL and returned as paise text: (sum * 100)::bigint::text (never JS floats).
 * Clinical data leaves the database as counts only (no readings, results or note text).
 */
const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

/** `to_char(column AT TIME ZONE tz, format) AS bucket`. */
const bucketOf = (trx, column, tz, r) =>
  trx.raw('to_char(?? AT TIME ZONE ?, ?) AS bucket', [column, tz, r.format]);

/** Rows whose `column` falls on a local calendar day of the range. */
const inRange = (q, column, tz, r) =>
  q.whereRaw('(?? AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date', [column, tz, r.from, r.to]);

/** Rows whose `column` falls on today's local date. */
const isToday = (q, column, tz) =>
  q.whereRaw('(?? AT TIME ZONE ?)::date = (now() AT TIME ZONE ?)::date', [column, tz, tz]);

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

/** The doctor profile linked to a staff login (one per user and organization), or undefined. */
export const findDoctorOfUser = (trx, org, userId) =>
  trx('doctors')
    .where({ organization_id: org, user_id: userId })
    .first('id', 'branch_id', 'display_name');

// ------------------------------------------------------------------------------------- queue
/**
 * Queue entries of the range by bucket. Day and month buckets use the queue date; hour buckets
 * (today) the time the patient was seen, else checked in, else given a token.
 */
const queueBucket = (trx, tz, r) =>
  trx.raw(
    `CASE WHEN ?::text = 'HH24'
       THEN to_char(coalesce(q.completed_at, q.checked_in_at, q.token_issued_at) AT TIME ZONE ?, 'HH24')
       ELSE to_char(q.queue_date, ?) END AS bucket`,
    [r.format, tz, r.format],
  );

const queueFigures = (trx) => [
  trx.raw("count(*) FILTER (WHERE q.status <> 'cancelled')::int AS bookings"),
  trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS seen"),
  trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_shows"),
  trx.raw(
    "count(*) FILTER (WHERE q.kind = 'walk_in' AND q.status <> 'cancelled')::int AS walk_ins",
  ),
  trx.raw(
    "count(*) FILTER (WHERE q.kind = 'appointment' AND q.status <> 'cancelled')::int AS appointments",
  ),
  trx.raw(
    `avg(extract(epoch FROM (q.called_at - q.checked_in_at)) / 60)
       FILTER (WHERE q.called_at IS NOT NULL AND q.checked_in_at IS NOT NULL) AS avg_wait`,
  ),
  trx.raw(
    `avg(extract(epoch FROM (q.completed_at - q.started_at)) / 60)
       FILTER (WHERE q.completed_at IS NOT NULL AND q.started_at IS NOT NULL) AS avg_consult`,
  ),
];

const queueBase = (trx, org, branchIds, r, doctorId) => {
  const q = scoped(
    trx('queue_entries as q')
      .where('q.organization_id', org)
      .whereBetween('q.queue_date', [r.from, r.to]),
    'q.branch_id',
    branchIds,
  );
  return doctorId ? q.where('q.doctor_id', doctorId) : q;
};

/** Per bucket: bookings, seen, no-shows, walk-ins, appointments, average wait and consultation. */
export const queueSeries = (trx, org, branchIds, tz, r, doctorId = null) =>
  queueBase(trx, org, branchIds, r, doctorId)
    .groupBy('bucket')
    .orderBy('bucket')
    .select(queueBucket(trx, tz, r), ...queueFigures(trx));

/** The same figures for the whole range. */
export const queueTotals = (trx, org, branchIds, r, doctorId = null) =>
  queueBase(trx, org, branchIds, r, doctorId).first(...queueFigures(trx));

/** Each doctor's patients seen, no-shows and hours in consultation in the range. */
export const doctorWorkload = (trx, org, branchIds, r) =>
  queueBase(trx, org, branchIds, r)
    .join('doctors as d', function joinDoctor() {
      this.on('d.id', '=', 'q.doctor_id').andOn('d.organization_id', '=', 'q.organization_id');
    })
    .groupBy('d.id', 'd.display_name')
    .orderBy([
      { column: 'seen', order: 'desc' },
      { column: 'd.display_name', order: 'asc' },
    ])
    .select(
      'd.display_name as doctor',
      trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS seen"),
      trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_shows"),
      trx.raw(
        `coalesce(sum(extract(epoch FROM (q.completed_at - q.started_at)))
           FILTER (WHERE q.completed_at IS NOT NULL AND q.started_at IS NOT NULL), 0) / 3600
           AS consult_hours`,
      ),
    );

/** Today's queue of one doctor, or of the branch scope, by status. */
export const queueToday = (trx, org, branchIds, tz, doctorId = null) => {
  const q = scoped(
    trx('queue_entries as q')
      .where('q.organization_id', org)
      .whereRaw('q.queue_date = (now() AT TIME ZONE ?)::date', [tz]),
    'q.branch_id',
    branchIds,
  );
  if (doctorId) q.where('q.doctor_id', doctorId);
  return q.first(
    trx.raw("count(*) FILTER (WHERE q.status <> 'cancelled')::int AS total"),
    trx.raw("count(*) FILTER (WHERE q.status = 'completed')::int AS completed"),
    trx.raw("count(*) FILTER (WHERE q.status IN ('booked', 'waiting', 'called'))::int AS waiting"),
    trx.raw("count(*) FILTER (WHERE q.status = 'in_consultation')::int AS in_consultation"),
    trx.raw("count(*) FILTER (WHERE q.status = 'no_show')::int AS no_shows"),
  );
};

/** Patients checked in today, by local hour. */
export const arrivalsTodayByHour = (trx, org, branchIds, tz) =>
  isToday(
    scoped(
      trx('queue_entries as q').where('q.organization_id', org).whereNotNull('q.checked_in_at'),
      'q.branch_id',
      branchIds,
    ),
    'q.checked_in_at',
    tz,
  )
    .groupBy('bucket')
    .orderBy('bucket')
    .select(
      trx.raw("to_char(q.checked_in_at AT TIME ZONE ?, 'HH24') AS bucket", [tz]),
      trx.raw('count(*)::int AS arrivals'),
    );

// --------------------------------------------------------------------------------------- IPD
/** Beds of active wards that are in service (not under maintenance). */
export const bedsInService = (trx, org, branchIds) =>
  scoped(
    trx('beds as b')
      .join('wards as w', function joinWard() {
        this.on('w.id', '=', 'b.ward_id').andOn('w.organization_id', '=', 'b.organization_id');
      })
      .where({ 'b.organization_id': org, 'w.status': 'active' })
      .whereNot('b.status', 'maintenance'),
    'b.branch_id',
    branchIds,
  ).first(
    trx.raw('count(*)::int AS in_service'),
    trx.raw("count(*) FILTER (WHERE b.status = 'occupied')::int AS occupied"),
  );

/** Patients admitted right now. */
export const inpatientsNow = (trx, org, branchIds) =>
  scoped(
    trx('ipd_admissions as a').where({ 'a.organization_id': org, 'a.status': 'admitted' }),
    'a.branch_id',
    branchIds,
  ).first(trx.raw('count(*)::int AS n'));

/**
 * Occupied beds at the end of each bucket (or now, for the bucket in progress): a stay occupies
 * its bed from bed_assigned_at until it is discharged or transferred. Buckets that have not
 * started yet are left out.
 */
export const occupancySeries = async (trx, org, branchIds, tz, r, step, last) => {
  // The scope as a PostgreSQL array literal (validated UUIDs), bound as one value.
  const scope = branchIds === null ? null : `{${branchIds.join(',')}}`;
  const { rows } = await trx.raw(
    `WITH pts AS (
       SELECT to_char(p, ?) AS bucket, least((p + ?::interval) AT TIME ZONE ?, now()) AS at
       FROM generate_series(?::timestamp, ?::timestamp, ?::interval) AS p
       WHERE p AT TIME ZONE ? <= now()
     )
     SELECT pts.bucket,
       (SELECT count(*) FROM ipd_admissions a
         WHERE a.organization_id = ?
           AND (?::uuid[] IS NULL OR a.branch_id = ANY (?::uuid[]))
           AND a.bed_assigned_at <= pts.at
           AND coalesce(a.discharged_at, a.transferred_at, 'infinity'::timestamptz) > pts.at)::int
         AS occupied
     FROM pts ORDER BY pts.bucket`,
    [r.format, step, tz, `${r.from} 00:00`, last, step, tz, org, scope, scope],
  );
  return rows;
};

/** New admissions (a transfer is not one) and discharges per bucket. */
export const admissionSeries = async (trx, org, branchIds, tz, r) => {
  const admitted = await inRange(
    scoped(
      trx('ipd_admissions as a').where('a.organization_id', org).whereNull('a.transferred_from_id'),
      'a.branch_id',
      branchIds,
    ),
    'a.admitted_at',
    tz,
    r,
  )
    .groupBy('bucket')
    .select(bucketOf(trx, 'a.admitted_at', tz, r), trx.raw('count(*)::int AS admissions'));
  const discharged = await inRange(
    scoped(
      trx('ipd_admissions as a')
        .where({ 'a.organization_id': org, 'a.status': 'discharged' })
        .whereNotNull('a.discharged_at'),
      'a.branch_id',
      branchIds,
    ),
    'a.discharged_at',
    tz,
    r,
  )
    .groupBy('bucket')
    .select(bucketOf(trx, 'a.discharged_at', tz, r), trx.raw('count(*)::int AS discharges'));
  return { admitted, discharged };
};

// ----------------------------------------------------------------------------------- billing
/** Payments received per bucket (paise). */
export const collectionSeries = (trx, org, branchIds, tz, r) =>
  inRange(
    scoped(trx('bill_payments as p').where('p.organization_id', org), 'p.branch_id', branchIds),
    'p.received_at',
    tz,
    r,
  )
    .groupBy('bucket')
    .select(
      bucketOf(trx, 'p.received_at', tz, r),
      trx.raw('(sum(p.amount) * 100)::bigint::text AS collected'),
      trx.raw('count(*)::int AS payments'),
    );

/** Payments received today by method (paise). */
export const collectionsTodayByMethod = (trx, org, branchIds, tz) =>
  isToday(
    scoped(trx('bill_payments as p').where('p.organization_id', org), 'p.branch_id', branchIds),
    'p.received_at',
    tz,
  )
    .groupBy('p.method')
    .orderBy('p.method')
    .select(
      'p.method',
      trx.raw('count(*)::int AS payments'),
      trx.raw('(sum(p.amount) * 100)::bigint::text AS amount'),
    );

// ------------------------------------------------------------------------------- diagnostics
const diagnostics = (trx, org, branchIds) =>
  scoped(trx('diagnostic_orders as o').where('o.organization_id', org), 'o.branch_id', branchIds);

/** Released results and their median ordered -> released time (seconds) per bucket. */
export const turnaroundSeries = (trx, org, branchIds, tz, r) =>
  inRange(diagnostics(trx, org, branchIds).where('o.status', 'released'), 'o.released_at', tz, r)
    .groupBy('bucket')
    .select(
      bucketOf(trx, 'o.released_at', tz, r),
      trx.raw('count(*)::int AS released'),
      trx.raw(
        `percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (o.released_at - o.ordered_at)))
           AS median_seconds`,
      ),
    );

/** The median ordered -> released time (seconds) of results released in the whole range. */
export const turnaroundOverall = (trx, org, branchIds, tz, r) =>
  inRange(
    diagnostics(trx, org, branchIds).where('o.status', 'released'),
    'o.released_at',
    tz,
    r,
  ).first(
    trx.raw(
      'percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (o.released_at - o.ordered_at))) AS median_seconds',
    ),
  );

/** Orders placed per bucket. */
export const orderSeries = (trx, org, branchIds, tz, r) =>
  inRange(diagnostics(trx, org, branchIds), 'o.ordered_at', tz, r)
    .groupBy('bucket')
    .select(
      bucketOf(trx, 'o.ordered_at', tz, r),
      trx.raw('count(*)::int AS ordered'),
      trx.raw("count(*) FILTER (WHERE o.priority = 'urgent')::int AS urgent"),
    );

/** Orders placed in the range by their current status; `orderedBy` limits them to one user. */
export const ordersByStatus = (trx, org, branchIds, tz, r, orderedBy = null) => {
  const q = inRange(diagnostics(trx, org, branchIds), 'o.ordered_at', tz, r);
  if (orderedBy) q.where('o.ordered_by_user_id', orderedBy);
  return q.groupBy('o.status').select('o.status', trx.raw('count(*)::int AS n'));
};

/** The tests ordered most in the range (top 10), with how many are still open. */
export const workloadByTest = (trx, org, branchIds, tz, r) =>
  inRange(diagnostics(trx, org, branchIds), 'o.ordered_at', tz, r)
    .join('diagnostic_tests as t', function joinTest() {
      this.on('t.id', '=', 'o.test_id').andOn('t.organization_id', '=', 'o.organization_id');
    })
    .whereNot('o.status', 'cancelled')
    .groupBy('t.id', 't.name', 't.kind')
    .orderBy([
      { column: 'orders', order: 'desc' },
      { column: 't.name', order: 'asc' },
    ])
    .limit(10)
    .select(
      't.name',
      't.kind',
      trx.raw('count(*)::int AS orders'),
      trx.raw("count(*) FILTER (WHERE o.status <> 'released')::int AS open"),
    );

/** Open urgent orders (oldest first, at most 8): test name, status and minutes waiting. */
export const urgentWaiting = (trx, org, branchIds) =>
  diagnostics(trx, org, branchIds)
    .join('diagnostic_tests as t', function joinTest() {
      this.on('t.id', '=', 'o.test_id').andOn('t.organization_id', '=', 'o.organization_id');
    })
    .where('o.priority', 'urgent')
    .whereIn('o.status', ['ordered', 'sample_collected', 'in_progress', 'resulted'])
    .orderBy('o.ordered_at')
    .limit(8)
    .select(
      'o.id',
      't.name as test',
      'o.status',
      trx.raw('floor(extract(epoch FROM (now() - o.ordered_at)) / 60)::int AS waiting_minutes'),
    );

/** Open orders now (urgent apart) and results released today. */
export const labNow = (trx, org, branchIds, tz) =>
  diagnostics(trx, org, branchIds).first(
    trx.raw(
      "count(*) FILTER (WHERE o.status IN ('ordered', 'sample_collected', 'in_progress', 'resulted'))::int AS open",
    ),
    trx.raw(
      `count(*) FILTER (WHERE o.status IN ('ordered', 'sample_collected', 'in_progress', 'resulted')
         AND o.priority = 'urgent')::int AS urgent_open`,
    ),
    trx.raw(
      `count(*) FILTER (WHERE o.status = 'released'
         AND (o.released_at AT TIME ZONE ?)::date = (now() AT TIME ZONE ?)::date)::int AS released_today`,
      [tz, tz],
    ),
  );

// ---------------------------------------------------------------------------------- pharmacy
/** Dispenses, units and their value (quantity x unit price, before tax, paise) per bucket. */
export const dispenseSeries = (trx, org, branchIds, tz, r) =>
  inRange(
    scoped(
      trx('pharmacy_dispenses as d').where('d.organization_id', org),
      'd.branch_id',
      branchIds,
    ),
    'd.dispensed_at',
    tz,
    r,
  )
    .groupBy('bucket')
    .select(
      bucketOf(trx, 'd.dispensed_at', tz, r),
      trx.raw('count(*)::int AS dispenses'),
      trx.raw('sum(d.quantity)::int AS units'),
      trx.raw('(sum(d.quantity * d.unit_price) * 100)::bigint::text AS value'),
    );

/** The ten medicines dispensed most (units) in the range. */
export const topMedicines = (trx, org, branchIds, tz, r) =>
  inRange(
    scoped(
      trx('pharmacy_dispenses as d')
        .join('inventory_items as i', function joinItem() {
          this.on('i.id', '=', 'd.item_id').andOn('i.organization_id', '=', 'd.organization_id');
        })
        .where('d.organization_id', org),
      'd.branch_id',
      branchIds,
    ),
    'd.dispensed_at',
    tz,
    r,
  )
    .groupBy('i.id', 'i.name', 'i.strength')
    .orderBy([
      { column: 'units', order: 'desc' },
      { column: 'i.name', order: 'asc' },
    ])
    .limit(10)
    .select(
      'i.name',
      'i.strength',
      trx.raw('sum(d.quantity)::int AS units'),
      trx.raw('count(*)::int AS dispenses'),
    );

/**
 * Stock on the shelf that can still be used (unexpired batches with stock), by item form, valued
 * at purchase cost (paise). Batches received without a cost are counted apart.
 */
export const stockValueByForm = (trx, org, branchIds, tz) =>
  scoped(
    trx('inventory_batches as b')
      .join('inventory_items as i', function joinItem() {
        this.on('i.id', '=', 'b.item_id').andOn('i.organization_id', '=', 'b.organization_id');
      })
      .where('b.organization_id', org)
      .where('b.qty_on_hand', '>', 0)
      .whereRaw('b.expiry_date > (now() AT TIME ZONE ?)::date', [tz]),
    'b.branch_id',
    branchIds,
  )
    .groupBy('i.form')
    .orderBy('i.form')
    .select(
      'i.form',
      trx.raw('sum(b.qty_on_hand)::int AS units'),
      trx.raw(
        '(coalesce(sum(b.qty_on_hand * b.purchase_cost) FILTER (WHERE b.purchase_cost IS NOT NULL), 0) * 100)::bigint::text AS value',
      ),
      trx.raw('count(*) FILTER (WHERE b.purchase_cost IS NULL)::int AS batches_without_cost'),
    );

/** Active items whose usable (unexpired) stock is below the reorder level, lowest first (10). */
export const lowStockItems = (trx, org, branchIds, tz) =>
  scoped(
    trx('inventory_items as i')
      .joinRaw(
        `CROSS JOIN LATERAL (
           SELECT coalesce(sum(b.qty_on_hand), 0)::int AS usable FROM inventory_batches b
           WHERE b.organization_id = i.organization_id AND b.item_id = i.id
             AND b.expiry_date > (now() AT TIME ZONE ?)::date
         ) AS s`,
        [tz],
      )
      .where({ 'i.organization_id': org, 'i.active': true })
      .whereRaw('s.usable < i.reorder_level'),
    'i.branch_id',
    branchIds,
  )
    .orderBy([
      { column: 's.usable', order: 'asc' },
      { column: 'i.name', order: 'asc' },
    ])
    .limit(10)
    .select('i.id', 'i.name', 'i.strength', 's.usable', 'i.reorder_level');

/** Batches with stock that expire within `days` days (soonest first, 10), expired ones apart. */
export const expiringBatches = (trx, org, branchIds, tz, days) =>
  scoped(
    trx('inventory_batches as b')
      .join('inventory_items as i', function joinItem() {
        this.on('i.id', '=', 'b.item_id').andOn('i.organization_id', '=', 'b.organization_id');
      })
      .where('b.organization_id', org)
      .where('b.qty_on_hand', '>', 0)
      .whereRaw('b.expiry_date <= (now() AT TIME ZONE ?)::date + ?::int', [tz, days]),
    'b.branch_id',
    branchIds,
  )
    .orderBy([
      { column: 'b.expiry_date', order: 'asc' },
      { column: 'i.name', order: 'asc' },
    ])
    .limit(10)
    .select(
      'i.id as item_id',
      'i.name',
      'i.strength',
      'b.batch_no',
      'b.expiry_date',
      'b.qty_on_hand',
      trx.raw('b.expiry_date <= (now() AT TIME ZONE ?)::date AS expired', [tz]),
    );

// ----------------------------------------------------------------------------------- nursing
/** Current readings (not replaced by a correction) of the range, with an out-of-range flag. */
const readings = (trx, org, branchIds, tz, r) =>
  inRange(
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
             JOIN vital_alert_ranges ar ON ar.organization_id = o.organization_id AND ar.vital = v.vital
             WHERE v.value < ar.low OR v.value > ar.high
           ) AS f`,
        )
        .where('o.organization_id', org)
        .whereNotExists(function notReplaced() {
          this.select(trx.raw('1'))
            .from('nursing_observations as c')
            .where('c.organization_id', org)
            .whereRaw('c.corrects_id = o.id');
        }),
      'o.branch_id',
      branchIds,
    ),
    'o.recorded_at',
    tz,
    r,
  );

/** Readings and readings with a vital out of range, per bucket (counts only). */
export const readingSeries = (trx, org, branchIds, tz, r) =>
  readings(trx, org, branchIds, tz, r)
    .groupBy('bucket')
    .select(
      bucketOf(trx, 'o.recorded_at', tz, r),
      trx.raw('count(*)::int AS readings'),
      trx.raw('count(*) FILTER (WHERE f.n > 0)::int AS out_of_range'),
    );

/** Readings of the range by nursing shift (local time: 06–14, 14–22, 22–06). Counts only. */
export const readingsByShift = (trx, org, branchIds, tz, r) =>
  readings(trx, org, branchIds, tz, r)
    .groupBy('shift')
    .select(
      trx.raw(
        `CASE WHEN extract(hour FROM o.recorded_at AT TIME ZONE ?) >= 6
                AND extract(hour FROM o.recorded_at AT TIME ZONE ?) < 14 THEN 'morning'
              WHEN extract(hour FROM o.recorded_at AT TIME ZONE ?) >= 14
                AND extract(hour FROM o.recorded_at AT TIME ZONE ?) < 22 THEN 'evening'
              ELSE 'night' END AS shift`,
        [tz, tz, tz, tz],
      ),
      trx.raw('count(*)::int AS readings'),
    );

// ---------------------------------------------------------------------------------- clinical
/** One doctor's notes: signed in the range, and drafts still open. Counts only. */
export const doctorNotes = (trx, org, doctorId, tz, r) =>
  trx('clinical_notes as n')
    .where({ 'n.organization_id': org, 'n.doctor_id': doctorId })
    .first(
      trx.raw(
        `count(*) FILTER (WHERE n.status = 'signed'
           AND (n.signed_at AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date)::int AS signed`,
        [tz, r.from, r.to],
      ),
      trx.raw("count(*) FILTER (WHERE n.status = 'draft')::int AS drafts"),
    );

/** One doctor's signed notes per bucket. */
export const doctorSignedSeries = (trx, org, doctorId, tz, r) =>
  inRange(
    trx('clinical_notes as n').where({
      'n.organization_id': org,
      'n.doctor_id': doctorId,
      'n.status': 'signed',
    }),
    'n.signed_at',
    tz,
    r,
  )
    .groupBy('bucket')
    .select(bucketOf(trx, 'n.signed_at', tz, r), trx.raw('count(*)::int AS signed'));
