/**
 * Migration 34: wards, beds and inpatient admissions (HMS roadmap §5, phase P2).
 * Nursing observations (roadmap migration 34 item 4) belong to phase P6 and are NOT created here.
 *
 * Invariants kept by the database, not only by the API:
 *  - a bed belongs to a ward of the same branch, an admission to a bed of the same branch
 *    (composite foreign keys that include branch_id);
 *  - an admission's encounter belongs to the same patient;
 *  - at most one active admission per bed and per patient (partial unique indexes), so two staff
 *    admitting at the same moment cannot both succeed;
 *  - an Idempotency-Key is used once per organization.
 * A transfer closes the current row as `transferred` and opens a new `admitted` row for the new
 * bed (`transferred_from_id`), so the bed history stays readable.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = ['wards', 'beds', 'ipd_admissions'];

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE wards (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id        uuid NOT NULL,
      name             text NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
      ward_type        text NOT NULL CHECK (ward_type IN ('general', 'icu', 'private', 'emergency')),
      status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, branch_id, id),
      UNIQUE (organization_id, branch_id, name),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id)
    );

    CREATE TABLE beds (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id        uuid NOT NULL,
      ward_id          uuid NOT NULL,
      bed_code         text NOT NULL CHECK (bed_code ~ '^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$'),
      status           text NOT NULL DEFAULT 'available'
                         CHECK (status IN ('available', 'occupied', 'maintenance')),
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, branch_id, id),
      UNIQUE (organization_id, branch_id, bed_code),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, ward_id) REFERENCES wards (organization_id, branch_id, id)
    );
    CREATE INDEX beds_ward ON beds (organization_id, ward_id);

    CREATE TABLE ipd_admissions (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id        uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id              uuid NOT NULL,
      patient_id             uuid NOT NULL,
      encounter_id           uuid NOT NULL,
      bed_id                 uuid NOT NULL,
      attending_doctor_id    uuid,
      status                 text NOT NULL DEFAULT 'admitted'
                               CHECK (status IN ('admitted', 'discharged', 'transferred')),
      idempotency_key        text CHECK (idempotency_key IS NULL OR length(idempotency_key) <= 100),
      admission_notes        text CHECK (admission_notes IS NULL OR length(admission_notes) <= 2000),
      discharge_summary      text CHECK (discharge_summary IS NULL OR length(discharge_summary) <= 4000),
      transfer_reason        text CHECK (transfer_reason IS NULL OR length(transfer_reason) <= 500),
      admitted_at            timestamptz NOT NULL DEFAULT now(),
      bed_assigned_at        timestamptz NOT NULL DEFAULT now(),
      discharged_at          timestamptz,
      transferred_at         timestamptz,
      transferred_from_id    uuid,
      admitted_by_user_id    uuid,
      discharged_by_user_id  uuid,
      created_at             timestamptz NOT NULL DEFAULT now(),
      updated_at             timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, patient_id, encounter_id)
        REFERENCES encounters (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, branch_id, bed_id) REFERENCES beds (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, attending_doctor_id) REFERENCES doctors (organization_id, id),
      FOREIGN KEY (organization_id, transferred_from_id) REFERENCES ipd_admissions (organization_id, id),
      FOREIGN KEY (organization_id, admitted_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, discharged_by_user_id) REFERENCES users (organization_id, id),
      CHECK ((status = 'discharged') = (discharged_at IS NOT NULL)),
      CHECK ((status = 'transferred') = (transferred_at IS NOT NULL)),
      CHECK (bed_assigned_at >= admitted_at)
    );
    CREATE UNIQUE INDEX ipd_one_active_per_bed
      ON ipd_admissions (organization_id, bed_id) WHERE status = 'admitted';
    CREATE UNIQUE INDEX ipd_one_active_per_patient
      ON ipd_admissions (organization_id, patient_id) WHERE status = 'admitted';
    CREATE INDEX ipd_admissions_branch_status
      ON ipd_admissions (organization_id, branch_id, status, admitted_at DESC);
    CREATE INDEX ipd_admissions_patient ON ipd_admissions (organization_id, patient_id);
  `);

  for (const table of NEW_TABLES) {
    await knex.raw(`
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${table}
        USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
        WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
    `);
  }
}

export async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS ipd_admissions;
    DROP TABLE IF EXISTS beds;
    DROP TABLE IF EXISTS wards;
  `);
}
