/**
 * Migration 39: clinical consultations, notes and prescriptions (HMS roadmap §5, phase P7).
 * Built on demo2 with fictional data (owner decision 2026-12-06); port to main only after a
 * legal/DPDP review and clinical sign-off.
 *
 * - `clinical_notes`: a doctor's consultation note for one encounter (an OPD visit from a queue
 *   token or appointment, or an inpatient stay). Sections are free text written by the doctor:
 *   chief complaint, history, examination, assessment/diagnosis, plan, an optional free-text
 *   ICD-10 code (no code list is stored or invented) and a follow-up date. A note is a `draft`
 *   (only its author sees and edits it) until the author signs it; a signed note never changes
 *   (database trigger). One open draft per doctor and encounter.
 * - `clinical_note_addenda`: corrections and later additions to a signed note, append-only.
 * - `prescriptions` (one per note) and `prescription_items`: medicines written by the doctor as
 *   free text and structured fields (name, optional pharmacy item, dose, frequency, duration,
 *   route, instructions, quantity). No dose or interaction rules exist in code or data. A
 *   prescription is signed together with its note and is then immutable.
 * - `pharmacy_dispenses.prescription_item_id`: which prescription line a dispense filled
 *   (optional; same patient enforced by the composite foreign key).
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = [
  'clinical_notes',
  'clinical_note_addenda',
  'prescriptions',
  'prescription_items',
];

async function setClinicalModule(knex, status) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id, code: 'clinical' })
      .update({ status });
  }
}

const text = (column, max) =>
  `${column} text CHECK (${column} IS NULL OR length(${column}) BETWEEN 1 AND ${max})`;

export async function up(knex) {
  await knex.raw(`
    -- Lets a note reference (encounter, patient, branch) together.
    ALTER TABLE encounters
      ADD CONSTRAINT encounters_org_branch_patient_id
      UNIQUE (organization_id, branch_id, patient_id, id);

    CREATE TABLE clinical_notes (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id           uuid NOT NULL,
      patient_id          uuid NOT NULL,
      encounter_id        uuid NOT NULL,
      doctor_id           uuid NOT NULL,
      author_user_id      uuid NOT NULL,
      status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed')),
      ${text('chief_complaint', 1000)},
      ${text('history', 8000)},
      ${text('examination', 8000)},
      ${text('assessment', 4000)},
      icd10_code          text CHECK (icd10_code IS NULL OR icd10_code ~ '^[A-Z][0-9][0-9A-Z](\\.[0-9A-Z]{1,4}){0,1}$'),
      ${text('plan', 8000)},
      follow_up_date      date,
      signed_at           timestamptz,
      signed_by_user_id   uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, patient_id, encounter_id)
        REFERENCES encounters (organization_id, branch_id, patient_id, id),
      FOREIGN KEY (organization_id, doctor_id) REFERENCES doctors (organization_id, id),
      FOREIGN KEY (organization_id, author_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, signed_by_user_id) REFERENCES users (organization_id, id),
      CHECK ((status = 'signed') = (signed_at IS NOT NULL)),
      CHECK ((status = 'signed') = (signed_by_user_id IS NOT NULL)),
      -- Only the author signs.
      CHECK (signed_by_user_id IS NULL OR signed_by_user_id = author_user_id),
      -- A signed note says something.
      CHECK (status = 'draft'
             OR num_nonnulls(chief_complaint, history, examination, assessment, plan) > 0)
    );
    CREATE UNIQUE INDEX clinical_notes_one_draft
      ON clinical_notes (organization_id, encounter_id, doctor_id) WHERE status = 'draft';
    CREATE INDEX clinical_notes_patient
      ON clinical_notes (organization_id, patient_id, created_at DESC);
    CREATE INDEX clinical_notes_doctor
      ON clinical_notes (organization_id, doctor_id, status, updated_at DESC);

    CREATE TABLE clinical_note_addenda (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      note_id             uuid NOT NULL,
      patient_id          uuid NOT NULL,
      body                text NOT NULL CHECK (length(body) BETWEEN 3 AND 4000),
      author_user_id      uuid NOT NULL,
      idempotency_key     text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      created_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, patient_id, note_id)
        REFERENCES clinical_notes (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, author_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX clinical_note_addenda_note ON clinical_note_addenda (organization_id, note_id, created_at);

    CREATE TABLE prescriptions (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id           uuid NOT NULL,
      patient_id          uuid NOT NULL,
      note_id             uuid NOT NULL,
      doctor_id           uuid NOT NULL,
      status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed')),
      ${text('notes', 1000)},
      signed_at           timestamptz,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, patient_id, id),
      UNIQUE (organization_id, note_id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id, note_id)
        REFERENCES clinical_notes (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, doctor_id) REFERENCES doctors (organization_id, id),
      CHECK ((status = 'signed') = (signed_at IS NOT NULL))
    );
    CREATE INDEX prescriptions_pending
      ON prescriptions (organization_id, branch_id, status, signed_at DESC);

    CREATE TABLE prescription_items (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      prescription_id     uuid NOT NULL,
      patient_id          uuid NOT NULL,
      line_no             smallint NOT NULL CHECK (line_no BETWEEN 1 AND 50),
      medicine_name       text NOT NULL CHECK (length(medicine_name) BETWEEN 2 AND 160),
      inventory_item_id   uuid,
      ${text('dose', 60)},
      ${text('frequency', 60)},
      ${text('duration', 60)},
      ${text('route', 40)},
      ${text('instructions', 300)},
      quantity            integer CHECK (quantity IS NULL OR quantity BETWEEN 1 AND 100000),
      created_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, patient_id, id),
      UNIQUE (organization_id, prescription_id, line_no),
      FOREIGN KEY (organization_id, patient_id, prescription_id)
        REFERENCES prescriptions (organization_id, patient_id, id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id, inventory_item_id) REFERENCES inventory_items (organization_id, id)
    );

    ALTER TABLE pharmacy_dispenses ADD COLUMN prescription_item_id uuid;
    ALTER TABLE pharmacy_dispenses
      ADD CONSTRAINT pharmacy_dispenses_prescription_item
      FOREIGN KEY (organization_id, patient_id, prescription_item_id)
      REFERENCES prescription_items (organization_id, patient_id, id);
    CREATE INDEX pharmacy_dispenses_prescription_item
      ON pharmacy_dispenses (organization_id, prescription_item_id)
      WHERE prescription_item_id IS NOT NULL;

    -- A signed note never changes and no note is deleted (a draft is kept as written).
    CREATE FUNCTION clinical_note_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'clinical notes are never deleted';
      END IF;
      IF OLD.status = 'signed' THEN
        RAISE EXCEPTION 'a signed clinical note is immutable; add an addendum instead';
      END IF;
      IF NEW.author_user_id <> OLD.author_user_id OR NEW.doctor_id <> OLD.doctor_id
         OR NEW.patient_id <> OLD.patient_id OR NEW.encounter_id <> OLD.encounter_id THEN
        RAISE EXCEPTION 'the author, patient and encounter of a note do not change';
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER clinical_notes_guard BEFORE UPDATE OR DELETE ON clinical_notes
      FOR EACH ROW EXECUTE FUNCTION clinical_note_guard();

    -- Addenda are append-only and belong to signed notes.
    CREATE FUNCTION clinical_addendum_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'addenda are append-only';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM clinical_notes n
                      WHERE n.organization_id = NEW.organization_id
                        AND n.id = NEW.note_id AND n.status = 'signed') THEN
        RAISE EXCEPTION 'an addendum is added only to a signed note';
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER clinical_note_addenda_guard BEFORE INSERT OR UPDATE OR DELETE ON clinical_note_addenda
      FOR EACH ROW EXECUTE FUNCTION clinical_addendum_guard();

    -- A signed prescription and its lines never change.
    CREATE FUNCTION prescription_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'prescriptions are never deleted';
      END IF;
      IF OLD.status = 'signed' THEN
        RAISE EXCEPTION 'a signed prescription is immutable';
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER prescriptions_guard BEFORE UPDATE OR DELETE ON prescriptions
      FOR EACH ROW EXECUTE FUNCTION prescription_guard();

    CREATE FUNCTION prescription_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      rx uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.prescription_id ELSE NEW.prescription_id END;
      org uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
    BEGIN
      IF TG_OP = 'UPDATE' AND NEW.prescription_id <> OLD.prescription_id THEN
        RAISE EXCEPTION 'a prescription line does not move to another prescription';
      END IF;
      IF EXISTS (SELECT 1 FROM prescriptions p
                  WHERE p.organization_id = org AND p.id = rx AND p.status = 'signed') THEN
        RAISE EXCEPTION 'a signed prescription is immutable';
      END IF;
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END
    $$;
    CREATE TRIGGER prescription_items_guard BEFORE INSERT OR UPDATE OR DELETE ON prescription_items
      FOR EACH ROW EXECUTE FUNCTION prescription_item_guard();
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

  await setClinicalModule(knex, 'active');
}

export async function down(knex) {
  await setClinicalModule(knex, 'planned');
  await knex.raw(`
    DROP INDEX IF EXISTS pharmacy_dispenses_prescription_item;
    ALTER TABLE pharmacy_dispenses DROP CONSTRAINT IF EXISTS pharmacy_dispenses_prescription_item;
    ALTER TABLE pharmacy_dispenses DROP COLUMN IF EXISTS prescription_item_id;
    DROP TABLE IF EXISTS prescription_items;
    DROP TABLE IF EXISTS prescriptions;
    DROP TABLE IF EXISTS clinical_note_addenda;
    DROP TABLE IF EXISTS clinical_notes;
    DROP FUNCTION IF EXISTS prescription_item_guard();
    DROP FUNCTION IF EXISTS prescription_guard();
    DROP FUNCTION IF EXISTS clinical_addendum_guard();
    DROP FUNCTION IF EXISTS clinical_note_guard();
    ALTER TABLE encounters DROP CONSTRAINT IF EXISTS encounters_org_branch_patient_id;
  `);
}
