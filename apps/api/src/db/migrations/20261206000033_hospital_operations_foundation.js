/**
 * Migration 33: hospital operations foundation (HMS roadmap §5, phase P2).
 *
 * 1. Catalog rows for the new Suntek-OPR modules (`product_modules`, platform catalog, no RLS).
 *    Only `ipd` is built in this phase, so it is `active`; the others stay `planned` until their
 *    phase ships (each later migration switches its own row to `active`).
 * 2. `encounters`: one visit of a patient to a branch (OPD, IPD or emergency). Admissions,
 *    and later consultations, orders and bills, hang off an encounter. Administrative fields
 *    only; no clinical content lives in this table.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const MODULES = [
  ['clinical', 'Clinical consultations & prescriptions', 'planned'],
  ['diagnostics', 'Lab & radiology orders', 'planned'],
  ['ipd', 'Inpatient admissions & bed management', 'active'],
  ['nursing', 'Nursing observations & vitals', 'planned'],
  ['billing', 'Patient billing & payments', 'planned'],
  ['pharmacy', 'Pharmacy & batch inventory', 'planned'],
];

export async function up(knex) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .insert(
        MODULES.map(([code, name, status]) => ({ product_id: product.id, code, name, status })),
      )
      .onConflict(['product_id', 'code'])
      .ignore();
  }

  await knex.raw(`
    CREATE TABLE encounters (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id           uuid NOT NULL,
      patient_id          uuid NOT NULL,
      doctor_id           uuid,
      appointment_id      uuid,
      queue_entry_id      uuid,
      visit_type          text NOT NULL CHECK (visit_type IN ('opd', 'ipd', 'emergency')),
      department_name     text CHECK (department_name IS NULL OR length(department_name) BETWEEN 2 AND 120),
      status              text NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'admitted', 'discharged', 'closed')),
      started_at          timestamptz NOT NULL DEFAULT now(),
      ended_at            timestamptz,
      created_by_user_id  uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      -- Lets an admission require that its encounter belongs to the same patient.
      UNIQUE (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, doctor_id) REFERENCES doctors (organization_id, id),
      FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments (organization_id, id),
      FOREIGN KEY (organization_id, queue_entry_id) REFERENCES queue_entries (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      CHECK ((status IN ('discharged', 'closed')) = (ended_at IS NOT NULL)),
      CHECK (ended_at IS NULL OR ended_at >= started_at)
    );
    CREATE INDEX encounters_patient ON encounters (organization_id, patient_id, started_at DESC);
    CREATE INDEX encounters_branch_status ON encounters (organization_id, branch_id, status, started_at DESC);

    ALTER TABLE encounters ENABLE ROW LEVEL SECURITY;
    ALTER TABLE encounters FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON encounters
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS encounters');
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id })
      .whereIn(
        'code',
        MODULES.map(([code]) => code),
      )
      .del();
  }
}
