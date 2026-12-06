/**
 * Migration 37: lab and radiology orders and results (HMS roadmap §5, phase P5).
 *
 * - `diagnostic_tests`: the test catalogue. A test is offered at one branch or, with no branch, at
 *   every branch of the organization. `kind` is `lab` (with a sample type) or `radiology` (with a
 *   modality). Price numeric(12,2).
 * - `diagnostic_test_parameters`: the result fields of a lab test (name, unit, reference range).
 *   `numeric` parameters may carry a low/high range from which the abnormal flag is computed;
 *   `ref_text` is the range as printed.
 * - `diagnostic_orders`: one test ordered for one patient (optionally for an encounter or an
 *   admission), with its priority, status, Idempotency-Key (unique per organization and test) and
 *   the bill and bill line the charge went on. `bill_line_item_id` is a reference, not a foreign
 *   key: cancelling an order removes its line from a draft bill.
 * - `diagnostic_results` (one per order: radiology findings and impression, lab comment) and
 *   `diagnostic_result_values` (one per lab parameter: the value as entered, the number, and a
 *   snapshot of the unit and range with the computed flag).
 *
 * Released results are immutable (database triggers): nothing about a released or cancelled order,
 * its result or its values changes afterwards. A correction is a new order.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = [
  'diagnostic_tests',
  'diagnostic_test_parameters',
  'diagnostic_orders',
  'diagnostic_results',
  'diagnostic_result_values',
];

async function setDiagnosticsModule(knex, status) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id, code: 'diagnostics' })
      .update({ status });
  }
}

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE diagnostic_tests (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id           uuid,
      code                text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
      name                text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
      kind                text NOT NULL CHECK (kind IN ('lab', 'radiology')),
      sample_type         text CHECK (sample_type IS NULL OR length(sample_type) BETWEEN 2 AND 60),
      modality            text CHECK (modality IS NULL OR modality IN ('xray', 'ultrasound', 'ct', 'mri', 'other')),
      description         text CHECK (description IS NULL OR length(description) <= 300),
      price               numeric(12, 2) NOT NULL CHECK (price >= 0),
      active              boolean NOT NULL DEFAULT true,
      created_by_user_id  uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      CHECK (kind = 'lab' OR sample_type IS NULL),
      CHECK (kind = 'radiology' OR modality IS NULL)
    );
    CREATE UNIQUE INDEX diagnostic_tests_code ON diagnostic_tests (organization_id, code);

    CREATE TABLE diagnostic_test_parameters (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      test_id          uuid NOT NULL,
      position         smallint NOT NULL CHECK (position BETWEEN 1 AND 100),
      name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
      unit             text CHECK (unit IS NULL OR length(unit) BETWEEN 1 AND 30),
      value_type       text NOT NULL DEFAULT 'numeric' CHECK (value_type IN ('numeric', 'text')),
      ref_low          numeric(14, 4),
      ref_high         numeric(14, 4),
      ref_text         text CHECK (ref_text IS NULL OR length(ref_text) BETWEEN 1 AND 120),
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, test_id) REFERENCES diagnostic_tests (organization_id, id),
      CHECK (ref_low IS NULL OR ref_high IS NULL OR ref_low <= ref_high),
      CHECK (value_type = 'numeric' OR (ref_low IS NULL AND ref_high IS NULL))
    );
    CREATE UNIQUE INDEX diagnostic_test_parameters_name
      ON diagnostic_test_parameters (organization_id, test_id, lower(name));

    CREATE TABLE diagnostic_orders (
      id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id              uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id                    uuid NOT NULL,
      patient_id                   uuid NOT NULL,
      encounter_id                 uuid,
      admission_id                 uuid,
      test_id                      uuid NOT NULL,
      kind                         text NOT NULL CHECK (kind IN ('lab', 'radiology')),
      price                        numeric(12, 2) NOT NULL CHECK (price >= 0),
      priority                     text NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent')),
      status                       text NOT NULL DEFAULT 'ordered'
                                     CHECK (status IN ('ordered', 'sample_collected', 'in_progress',
                                                       'resulted', 'released', 'cancelled')),
      ordered_by_user_id           uuid NOT NULL,
      ordered_at                   timestamptz NOT NULL DEFAULT now(),
      sample_collected_by_user_id  uuid,
      sample_collected_at          timestamptz,
      started_at                   timestamptz,
      resulted_at                  timestamptz,
      released_by_user_id          uuid,
      released_at                  timestamptz,
      cancelled_by_user_id         uuid,
      cancelled_at                 timestamptz,
      cancel_reason                text CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 3 AND 300),
      idempotency_key              text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      bill_id                      uuid NOT NULL,
      bill_line_item_id            uuid NOT NULL,
      updated_at                   timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      -- One request (Idempotency-Key) orders each test at most once.
      UNIQUE (organization_id, idempotency_key, test_id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, patient_id, encounter_id)
        REFERENCES encounters (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, admission_id) REFERENCES ipd_admissions (organization_id, id),
      FOREIGN KEY (organization_id, test_id) REFERENCES diagnostic_tests (organization_id, id),
      FOREIGN KEY (organization_id, bill_id) REFERENCES patient_bills (organization_id, id),
      FOREIGN KEY (organization_id, ordered_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, sample_collected_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, released_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, cancelled_by_user_id) REFERENCES users (organization_id, id),
      CHECK (kind = 'lab' OR sample_collected_at IS NULL),
      CHECK (status <> 'released' OR (released_at IS NOT NULL AND released_by_user_id IS NOT NULL)),
      CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
    );
    CREATE INDEX diagnostic_orders_worklist
      ON diagnostic_orders (organization_id, branch_id, status, ordered_at DESC);
    CREATE INDEX diagnostic_orders_patient
      ON diagnostic_orders (organization_id, patient_id, ordered_at DESC);

    CREATE TABLE diagnostic_results (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      order_id            uuid NOT NULL,
      findings            text CHECK (findings IS NULL OR length(findings) BETWEEN 1 AND 8000),
      impression          text CHECK (impression IS NULL OR length(impression) BETWEEN 1 AND 2000),
      comment             text CHECK (comment IS NULL OR length(comment) BETWEEN 1 AND 2000),
      entered_by_user_id  uuid NOT NULL,
      entered_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, order_id),
      FOREIGN KEY (organization_id, order_id) REFERENCES diagnostic_orders (organization_id, id),
      FOREIGN KEY (organization_id, entered_by_user_id) REFERENCES users (organization_id, id)
    );

    CREATE TABLE diagnostic_result_values (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      order_id         uuid NOT NULL,
      parameter_id     uuid NOT NULL,
      position         smallint NOT NULL,
      name             text NOT NULL,
      unit             text,
      ref_low          numeric(14, 4),
      ref_high         numeric(14, 4),
      ref_text         text,
      value_text       text NOT NULL CHECK (length(value_text) BETWEEN 1 AND 60),
      value_numeric    numeric(14, 4),
      flag             text CHECK (flag IS NULL OR flag IN ('low', 'high', 'normal', 'abnormal')),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, order_id, parameter_id),
      FOREIGN KEY (organization_id, order_id) REFERENCES diagnostic_orders (organization_id, id)
    );

    -- Released (and cancelled) orders are final: the order row, its result and its values never
    -- change again, and orders are never deleted.
    CREATE FUNCTION diagnostic_order_final() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'diagnostic orders are never deleted';
      END IF;
      IF OLD.status IN ('released', 'cancelled') THEN
        RAISE EXCEPTION 'a % diagnostic order is final', OLD.status;
      END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER diagnostic_orders_final BEFORE UPDATE OR DELETE ON diagnostic_orders
      FOR EACH ROW EXECUTE FUNCTION diagnostic_order_final();

    CREATE FUNCTION diagnostic_result_final() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      oid uuid;
    BEGIN
      IF TG_OP = 'INSERT' THEN oid := NEW.order_id; ELSE oid := OLD.order_id; END IF;
      IF EXISTS (SELECT 1 FROM diagnostic_orders o
                  WHERE o.id = oid AND o.status IN ('released', 'cancelled')) THEN
        RAISE EXCEPTION 'released diagnostic results are immutable';
      END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END
    $$;
    CREATE TRIGGER diagnostic_results_final BEFORE INSERT OR UPDATE OR DELETE ON diagnostic_results
      FOR EACH ROW EXECUTE FUNCTION diagnostic_result_final();
    CREATE TRIGGER diagnostic_result_values_final
      BEFORE INSERT OR UPDATE OR DELETE ON diagnostic_result_values
      FOR EACH ROW EXECUTE FUNCTION diagnostic_result_final();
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

  await setDiagnosticsModule(knex, 'active');
}

export async function down(knex) {
  await setDiagnosticsModule(knex, 'planned');
  await knex.raw(`
    DROP TABLE IF EXISTS diagnostic_result_values;
    DROP TABLE IF EXISTS diagnostic_results;
    DROP TABLE IF EXISTS diagnostic_orders;
    DROP TABLE IF EXISTS diagnostic_test_parameters;
    DROP TABLE IF EXISTS diagnostic_tests;
    DROP FUNCTION IF EXISTS diagnostic_result_final();
    DROP FUNCTION IF EXISTS diagnostic_order_final();
  `);
}
