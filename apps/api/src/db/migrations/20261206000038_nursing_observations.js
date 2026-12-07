/**
 * Migration 38: nursing station, vital signs and nursing observations for admitted patients
 * (HMS roadmap §5 migration 34 item 4, phase P6).
 *
 * - `vital_alert_ranges`: per organization and vital sign, the low/high values outside which a
 *   reading is flagged. These are DATA set by the organization's clinical team (owner, admin or
 *   clinic manager), never constants in code. No rows are created here: without a range a vital is
 *   simply not flagged.
 * - `nursing_observations`: one set of readings taken at the bedside (temperature, pulse,
 *   respiratory rate, blood pressure, SpO2, pain score, optional blood sugar and intake/output)
 *   and/or a nursing note, for one admission. The admission, patient and branch must match one
 *   admission row (composite foreign key). `recorded_at` is when the reading was taken; `created_at`
 *   is when it was entered.
 *
 * Observations are append-only (database trigger): a reading is never changed or deleted. A
 * correction is a new row whose `corrects_id` names the reading it replaces, with a reason; a
 * reading is replaced at most once (correct the newest version). New rows are accepted only while
 * the admission is `admitted`.
 *
 * The CHECK bounds below are input limits that reject obvious typing errors (pulse 0–300, SpO2
 * 0–100 …), not clinical thresholds.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = ['vital_alert_ranges', 'nursing_observations'];

async function setNursingModule(knex, status) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id, code: 'nursing' })
      .update({ status });
  }
}

export async function up(knex) {
  await knex.raw(`
    -- Lets an observation reference (admission, patient, branch) together.
    ALTER TABLE ipd_admissions
      ADD CONSTRAINT ipd_admissions_org_branch_patient_id
      UNIQUE (organization_id, branch_id, patient_id, id);

    CREATE TABLE vital_alert_ranges (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      vital               text NOT NULL CHECK (vital IN ('temperature', 'pulse', 'resp_rate',
                            'bp_systolic', 'bp_diastolic', 'spo2', 'pain_score', 'blood_sugar')),
      low                 numeric(6, 1),
      high                numeric(6, 1),
      unit                text NOT NULL CHECK (length(unit) BETWEEN 1 AND 20),
      note                text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 300),
      updated_by_user_id  uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, vital),
      FOREIGN KEY (organization_id, updated_by_user_id) REFERENCES users (organization_id, id),
      CHECK (low IS NULL OR high IS NULL OR low <= high)
    );

    CREATE TABLE nursing_observations (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id            uuid NOT NULL,
      admission_id         uuid NOT NULL,
      patient_id           uuid NOT NULL,
      recorded_at          timestamptz NOT NULL DEFAULT now(),
      recorded_by_user_id  uuid NOT NULL,
      temperature_c        numeric(4, 1) CHECK (temperature_c BETWEEN 25.0 AND 45.0),
      pulse_bpm            smallint CHECK (pulse_bpm BETWEEN 0 AND 300),
      resp_rate            smallint CHECK (resp_rate BETWEEN 0 AND 80),
      bp_systolic          smallint CHECK (bp_systolic BETWEEN 0 AND 300),
      bp_diastolic         smallint CHECK (bp_diastolic BETWEEN 0 AND 250),
      spo2_pct             smallint CHECK (spo2_pct BETWEEN 0 AND 100),
      pain_score           smallint CHECK (pain_score BETWEEN 0 AND 10),
      blood_sugar_mg_dl    smallint CHECK (blood_sugar_mg_dl BETWEEN 0 AND 2000),
      intake_ml            integer CHECK (intake_ml BETWEEN 0 AND 20000),
      output_ml            integer CHECK (output_ml BETWEEN 0 AND 20000),
      note                 text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 2000),
      corrects_id          uuid,
      correction_reason    text CHECK (correction_reason IS NULL
                                       OR length(correction_reason) BETWEEN 3 AND 300),
      idempotency_key      text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      created_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, patient_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, patient_id, admission_id)
        REFERENCES ipd_admissions (organization_id, branch_id, patient_id, id),
      -- A correction replaces a reading of the same patient.
      FOREIGN KEY (organization_id, patient_id, corrects_id)
        REFERENCES nursing_observations (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, recorded_by_user_id) REFERENCES users (organization_id, id),
      CHECK (bp_systolic IS NULL OR bp_diastolic IS NULL OR bp_diastolic < bp_systolic),
      CHECK ((corrects_id IS NULL) = (correction_reason IS NULL)),
      CHECK (num_nonnulls(temperature_c, pulse_bpm, resp_rate, bp_systolic, bp_diastolic, spo2_pct,
                          pain_score, blood_sugar_mg_dl, intake_ml, output_ml, note) > 0)
    );
    -- A reading is replaced at most once (two nurses correcting it at once: one wins).
    CREATE UNIQUE INDEX nursing_observations_one_correction
      ON nursing_observations (organization_id, corrects_id) WHERE corrects_id IS NOT NULL;
    CREATE INDEX nursing_observations_admission
      ON nursing_observations (organization_id, admission_id, recorded_at DESC);
    CREATE INDEX nursing_observations_patient
      ON nursing_observations (organization_id, patient_id, recorded_at DESC);

    CREATE FUNCTION nursing_observation_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'nursing observations are append-only; record a correction instead';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM ipd_admissions a
                      WHERE a.organization_id = NEW.organization_id
                        AND a.id = NEW.admission_id
                        AND a.status = 'admitted') THEN
        RAISE EXCEPTION 'observations are recorded only for admitted patients';
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER nursing_observations_append_only
      BEFORE INSERT OR UPDATE OR DELETE ON nursing_observations
      FOR EACH ROW EXECUTE FUNCTION nursing_observation_append_only();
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

  await setNursingModule(knex, 'active');
}

export async function down(knex) {
  await setNursingModule(knex, 'planned');
  await knex.raw(`
    DROP TABLE IF EXISTS nursing_observations;
    DROP TABLE IF EXISTS vital_alert_ranges;
    DROP FUNCTION IF EXISTS nursing_observation_append_only();
    ALTER TABLE ipd_admissions DROP CONSTRAINT IF EXISTS ipd_admissions_org_branch_patient_id;
  `);
}
