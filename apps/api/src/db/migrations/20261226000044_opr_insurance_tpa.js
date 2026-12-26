/**
 * Migration 44 (Suntek-OPR): patient TPA & insurance claims workflow.
 *
 * Distinct from HR `employee_claims` (which belong to Suntek-HRS). Tracks hospital preauthorization,
 * submission, queries, approval/rejection, and idempotent settlement against `patient_bills`.
 *
 * - `insurance_payers`: directory of TPAs, insurers, government schemes, and corporate payers.
 * - `insurance_claim_counters`: atomic per-org counter for `CLM-000001`.
 * - `insurance_claims`: one claim per patient insurance request (optional link to bill/admission).
 * - `insurance_claim_events`: append-only audit trail of every stage transition.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = [
  'insurance_payers',
  'insurance_claim_counters',
  'insurance_claims',
  'insurance_claim_events',
];
const STAGES =
  "('preauthorization', 'submitted', 'query_raised', 'approved', 'rejected', 'paid')";
const PAYER_TYPES = "('tpa', 'insurer', 'government', 'corporate')";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE insurance_payers (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      name             text NOT NULL CHECK (length(name) BETWEEN 2 AND 160),
      payer_type       text NOT NULL DEFAULT 'tpa' CHECK (payer_type IN ${PAYER_TYPES}),
      code             text CHECK (code IS NULL OR length(code) BETWEEN 1 AND 40),
      contact_phone    text CHECK (contact_phone IS NULL OR length(contact_phone) BETWEEN 4 AND 30),
      contact_email    text CHECK (contact_email IS NULL OR length(contact_email) BETWEEN 3 AND 160),
      active           boolean NOT NULL DEFAULT true,
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id)
    );
    CREATE UNIQUE INDEX insurance_payers_org_name
      ON insurance_payers (organization_id, lower(name));

    CREATE TABLE insurance_claim_counters (
      organization_id  uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE RESTRICT,
      last_number      bigint NOT NULL CHECK (last_number > 0),
      updated_at       timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE insurance_claims (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id        uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id              uuid NOT NULL,
      patient_id             uuid NOT NULL,
      bill_id                uuid,
      admission_id           uuid,
      payer_id               uuid,
      insurer_name           text NOT NULL CHECK (length(insurer_name) BETWEEN 2 AND 160),
      policy_number          text CHECK (policy_number IS NULL OR length(policy_number) BETWEEN 2 AND 80),
      claim_number           text NOT NULL CHECK (claim_number ~ '^CLM-[0-9]{6,}$'),
      stage                  text NOT NULL DEFAULT 'preauthorization' CHECK (stage IN ${STAGES}),
      claimed_amount         numeric(12, 2) NOT NULL CHECK (claimed_amount > 0),
      approved_amount        numeric(12, 2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
      paid_amount            numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
      settlement_payment_id  uuid,
      settlement_idempotency_key text CHECK (settlement_idempotency_key IS NULL OR length(settlement_idempotency_key) BETWEEN 8 AND 100),
      notes                  text CHECK (notes IS NULL OR length(notes) <= 1000),
      idempotency_key        text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      created_by_user_id     uuid NOT NULL,
      updated_by_user_id     uuid,
      created_at             timestamptz NOT NULL DEFAULT now(),
      updated_at             timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, claim_number),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, branch_id, bill_id)
        REFERENCES patient_bills (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, patient_id, admission_id)
        REFERENCES ipd_admissions (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, payer_id) REFERENCES insurance_payers (organization_id, id),
      FOREIGN KEY (organization_id, settlement_payment_id)
        REFERENCES bill_payments (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, updated_by_user_id) REFERENCES users (organization_id, id),
      CHECK (approved_amount <= claimed_amount),
      CHECK (paid_amount <= approved_amount),
      CHECK (stage <> 'approved' OR approved_amount > 0),
      CHECK (stage <> 'paid' OR paid_amount > 0),
      CHECK (stage IN ('approved', 'paid') OR paid_amount = 0)
    );
    CREATE UNIQUE INDEX insurance_claims_settlement_payment
      ON insurance_claims (organization_id, settlement_payment_id)
      WHERE settlement_payment_id IS NOT NULL;
    CREATE UNIQUE INDEX insurance_claims_settlement_key
      ON insurance_claims (organization_id, settlement_idempotency_key)
      WHERE settlement_idempotency_key IS NOT NULL;
    CREATE INDEX insurance_claims_branch_stage
      ON insurance_claims (organization_id, branch_id, stage, created_at DESC);
    CREATE INDEX insurance_claims_patient ON insurance_claims (organization_id, patient_id);

    CREATE TABLE insurance_claim_events (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      claim_id         uuid NOT NULL,
      from_stage       text CHECK (from_stage IS NULL OR from_stage IN ${STAGES}),
      to_stage         text NOT NULL CHECK (to_stage IN ${STAGES}),
      amount           numeric(12, 2) CHECK (amount IS NULL OR amount >= 0),
      note             text CHECK (note IS NULL OR length(note) <= 1000),
      actor_user_id    uuid NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, claim_id) REFERENCES insurance_claims (organization_id, id),
      FOREIGN KEY (organization_id, actor_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX insurance_claim_events_claim
      ON insurance_claim_events (organization_id, claim_id, created_at);

    CREATE FUNCTION insurance_claim_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'insurance claim events are append-only';
    END
    $$;
    CREATE TRIGGER insurance_claim_events_immutable BEFORE UPDATE OR DELETE ON insurance_claim_events
      FOR EACH ROW EXECUTE FUNCTION insurance_claim_events_append_only();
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
    DROP TABLE IF EXISTS insurance_claim_events;
    DROP TABLE IF EXISTS insurance_claims;
    DROP TABLE IF EXISTS insurance_claim_counters;
    DROP TABLE IF EXISTS insurance_payers;
    DROP FUNCTION IF EXISTS insurance_claim_events_append_only();
  `);
}
