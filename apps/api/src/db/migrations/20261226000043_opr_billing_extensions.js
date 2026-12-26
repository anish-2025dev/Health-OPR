/**
 * Migration 43 (Suntek-OPR): billing extensions for HTML feature parity.
 *
 * - Adds `bank_transfer` and `insurance_tpa` to `bill_payments.method`.
 * - `patient_deposits`: append-only patient deposit / advance ledger (`deposit`, `apply`, `refund`).
 * - `bill_refunds`: append-only credit notes / refunds against paid or partially paid bills.
 *
 * Both new tables keep `organization_id`, composite tenant FKs, canonical RLS policies, and
 * append-only triggers (never edited or deleted).
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = ['patient_deposits', 'bill_refunds'];
const OLD_METHODS = "('cash', 'card', 'upi', 'other')";
const NEW_METHODS = "('cash', 'card', 'upi', 'bank_transfer', 'insurance_tpa', 'other')";

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE bill_payments DROP CONSTRAINT IF EXISTS bill_payments_method_check;
    ALTER TABLE bill_payments
      ADD CONSTRAINT bill_payments_method_check CHECK (method IN ${NEW_METHODS});

    CREATE TABLE patient_deposits (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id            uuid NOT NULL,
      patient_id           uuid NOT NULL,
      bill_id              uuid,
      entry_type           text NOT NULL CHECK (entry_type IN ('deposit', 'apply', 'refund')),
      amount               numeric(12, 2) NOT NULL CHECK (amount > 0),
      method               text NOT NULL CHECK (method IN ${NEW_METHODS}),
      reference            text CHECK (reference IS NULL OR length(reference) BETWEEN 1 AND 100),
      note                 text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 300),
      idempotency_key      text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      recorded_by_user_id  uuid NOT NULL,
      recorded_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, bill_id)
        REFERENCES patient_bills (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, recorded_by_user_id) REFERENCES users (organization_id, id),
      CHECK (entry_type <> 'apply' OR bill_id IS NOT NULL)
    );
    CREATE INDEX patient_deposits_patient
      ON patient_deposits (organization_id, patient_id, recorded_at DESC);
    CREATE INDEX patient_deposits_branch
      ON patient_deposits (organization_id, branch_id, recorded_at DESC);

    CREATE FUNCTION patient_deposits_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'patient deposits are append-only';
    END
    $$;
    CREATE TRIGGER patient_deposits_immutable BEFORE UPDATE OR DELETE ON patient_deposits
      FOR EACH ROW EXECUTE FUNCTION patient_deposits_append_only();

    CREATE TABLE bill_refunds (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id            uuid NOT NULL,
      bill_id              uuid NOT NULL,
      amount               numeric(12, 2) NOT NULL CHECK (amount > 0),
      method               text NOT NULL CHECK (method IN ${NEW_METHODS}),
      reason               text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
      reference            text CHECK (reference IS NULL OR length(reference) BETWEEN 1 AND 100),
      idempotency_key      text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      refunded_by_user_id  uuid NOT NULL,
      refunded_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id, bill_id)
        REFERENCES patient_bills (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, refunded_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX bill_refunds_bill ON bill_refunds (organization_id, bill_id, refunded_at);
    CREATE INDEX bill_refunds_branch ON bill_refunds (organization_id, branch_id, refunded_at);

    CREATE FUNCTION bill_refunds_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'bill refunds are append-only';
    END
    $$;
    CREATE TRIGGER bill_refunds_immutable BEFORE UPDATE OR DELETE ON bill_refunds
      FOR EACH ROW EXECUTE FUNCTION bill_refunds_append_only();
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

/**
 * Backward-compatible application rollback: never deletes posted financial ledgers or narrows
 * `bill_payments_method_check` while `bank_transfer` / `insurance_tpa` payments exist.
 * Removing populated deposit/refund ledgers or historical payment methods requires a separate,
 * reviewed data-retention and archive migration approved by finance and engineering.
 */
export async function down(knex) {
  await knex.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM bill_refunds) THEN
        RAISE NOTICE 'Preserving bill_refunds because it contains posted refund rows';
      ELSE
        DROP TABLE IF EXISTS bill_refunds;
        DROP FUNCTION IF EXISTS bill_refunds_append_only();
      END IF;

      IF EXISTS (SELECT 1 FROM patient_deposits) THEN
        RAISE NOTICE 'Preserving patient_deposits because it contains posted deposit rows';
      ELSE
        DROP TABLE IF EXISTS patient_deposits;
        DROP FUNCTION IF EXISTS patient_deposits_append_only();
      END IF;

      IF EXISTS (
        SELECT 1 FROM bill_payments WHERE method IN ('bank_transfer', 'insurance_tpa')
      ) THEN
        RAISE NOTICE 'Preserving expanded bill_payments_method_check because bank_transfer/insurance_tpa rows exist';
      ELSE
        ALTER TABLE bill_payments DROP CONSTRAINT IF EXISTS bill_payments_method_check;
        ALTER TABLE bill_payments
          ADD CONSTRAINT bill_payments_method_check CHECK (method IN ${OLD_METHODS});
      END IF;
    END
    $$;
  `);
}
