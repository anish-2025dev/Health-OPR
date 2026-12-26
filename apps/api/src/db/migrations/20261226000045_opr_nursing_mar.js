/**
 * Migration 45 (Suntek-OPR): Medication Administration Record (MAR) for admitted patients.
 *
 * Extends the gated `nursing` module (D1): append-only record of every dose given, missed, held,
 * or refused during an inpatient admission, with optional link to a signed `prescription_items`
 * row (only used when the `clinical` module is enabled).
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE medication_administrations (
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id       uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id             uuid NOT NULL,
      admission_id          uuid NOT NULL,
      patient_id            uuid NOT NULL,
      prescription_item_id  uuid,
      medicine_name         text NOT NULL CHECK (length(medicine_name) BETWEEN 2 AND 160),
      dose_given            text CHECK (dose_given IS NULL OR length(dose_given) BETWEEN 1 AND 80),
      route                 text CHECK (route IS NULL OR length(route) BETWEEN 1 AND 40),
      status                text NOT NULL CHECK (status IN ('given', 'missed', 'held', 'refused')),
      note                  text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 500),
      administered_at       timestamptz NOT NULL DEFAULT now(),
      nurse_user_id         uuid NOT NULL,
      idempotency_key       text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      created_at            timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, patient_id, admission_id)
        REFERENCES ipd_admissions (organization_id, branch_id, patient_id, id),
      FOREIGN KEY (organization_id, patient_id, prescription_item_id)
        REFERENCES prescription_items (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, nurse_user_id) REFERENCES users (organization_id, id),
      CHECK (status = 'given' OR (note IS NOT NULL AND length(note) >= 3))
    );
    CREATE INDEX medication_administrations_admission
      ON medication_administrations (organization_id, admission_id, administered_at DESC);
    CREATE INDEX medication_administrations_patient
      ON medication_administrations (organization_id, patient_id, administered_at DESC);

    CREATE FUNCTION medication_administrations_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'medication administration records are append-only';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM ipd_admissions a
                      WHERE a.organization_id = NEW.organization_id
                        AND a.id = NEW.admission_id
                        AND a.status = 'admitted') THEN
        RAISE EXCEPTION 'medication administration is recorded only for admitted patients';
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER medication_administrations_immutable
      BEFORE INSERT OR UPDATE OR DELETE ON medication_administrations
      FOR EACH ROW EXECUTE FUNCTION medication_administrations_append_only();

    ALTER TABLE medication_administrations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE medication_administrations FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON medication_administrations
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS medication_administrations;
    DROP FUNCTION IF EXISTS medication_administrations_append_only();
  `);
}
