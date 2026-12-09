/** Active patients per organization, numbers only, for the platform console (plan M2c, C6). */
export const countActivePatients = (trx) =>
  trx('patients')
    .where({ status: 'active' })
    .groupBy('organization_id')
    .select('organization_id', trx.raw('count(*)::int AS n'));
