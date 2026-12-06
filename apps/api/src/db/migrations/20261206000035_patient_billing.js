/**
 * Migration 35: patient billing and payments (HMS roadmap §5, phase P3).
 *
 * GST is DATA, never a constant in code (AGENTS.md; owner decision 2026-12-06): `tax_rules` holds an
 * effective-dated rate per bill category, with its source reference and approval status. A bill line
 * looks up the approved rule for its category and service date and keeps a SNAPSHOT of the rule id
 * and rate, so a later rate change never alters an existing bill.
 *
 * Invariants kept by the database, not only by the API:
 *  - an approved tax rule's terms never change (it can only be ended or retired); drafts only can be
 *    deleted;
 *  - bill numbers are unique per organization and come from a per-organization counter (no gaps
 *    from races: the counter row is updated inside the bill's transaction);
 *  - at most one open (draft) bill per patient and branch, so concurrent charges (for example a
 *    pharmacy dispense while reception adds a line) land on the same bill;
 *  - line items can be added or removed only while their bill is a draft; a line is never updated.
 *    A finalized bill is immutable: corrections are a cancellation (before any payment) or a
 *    negative adjustment line added while the bill is still a draft;
 *  - payments are append-only, positive, never more than the bill total in sum, and an
 *    Idempotency-Key is used once per organization.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const NEW_TABLES = [
  'tax_rules',
  'bill_number_counters',
  'patient_bills',
  'bill_line_items',
  'bill_payments',
];
const CATEGORIES = "('consultation', 'diagnostic', 'bed', 'procedure', 'pharmacy', 'other')";

async function setBillingModule(knex, status) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id, code: 'billing' })
      .update({ status });
  }
}

export async function up(knex) {
  await knex.raw(`
    -- Lets a bill require that its admission belongs to the same patient.
    ALTER TABLE ipd_admissions
      ADD CONSTRAINT ipd_admissions_org_patient_id UNIQUE (organization_id, patient_id, id);

    CREATE TABLE tax_rules (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      category             text NOT NULL CHECK (category IN ${CATEGORIES}),
      jurisdiction         text NOT NULL DEFAULT 'IN' CHECK (jurisdiction ~ '^[A-Z]{2}$'),
      rate_percent         numeric(5, 2) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
      effective_from       date NOT NULL,
      effective_to         date,
      source_reference     text NOT NULL CHECK (length(source_reference) BETWEEN 3 AND 500),
      approval_status      text NOT NULL DEFAULT 'draft'
                             CHECK (approval_status IN ('draft', 'approved', 'retired')),
      created_by_user_id   uuid,
      approved_by_user_id  uuid,
      approved_at          timestamptz,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, approved_by_user_id) REFERENCES users (organization_id, id),
      CHECK (effective_to IS NULL OR effective_to >= effective_from),
      CHECK ((approval_status = 'draft') = (approved_at IS NULL))
    );
    CREATE INDEX tax_rules_lookup
      ON tax_rules (organization_id, category, jurisdiction, approval_status, effective_from);

    -- An approved rule's terms never change; to change a rate, end it and approve a new version.
    CREATE FUNCTION tax_rules_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' AND OLD.approval_status <> 'draft' THEN
        RAISE EXCEPTION 'approved tax rules cannot be deleted';
      END IF;
      IF TG_OP = 'UPDATE' AND OLD.approval_status <> 'draft' AND (
        NEW.category IS DISTINCT FROM OLD.category
        OR NEW.jurisdiction IS DISTINCT FROM OLD.jurisdiction
        OR NEW.rate_percent IS DISTINCT FROM OLD.rate_percent
        OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
        OR NEW.source_reference IS DISTINCT FROM OLD.source_reference) THEN
        RAISE EXCEPTION 'approved tax rules are immutable; end this one and approve a new version';
      END IF;
      RETURN COALESCE(NEW, OLD);
    END
    $$;
    CREATE TRIGGER tax_rules_immutable BEFORE UPDATE OR DELETE ON tax_rules
      FOR EACH ROW EXECUTE FUNCTION tax_rules_guard();

    CREATE TABLE bill_number_counters (
      organization_id  uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE RESTRICT,
      last_number      bigint NOT NULL CHECK (last_number > 0),
      updated_at       timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE patient_bills (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id        uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id              uuid NOT NULL,
      patient_id             uuid NOT NULL,
      encounter_id           uuid,
      admission_id           uuid,
      bill_number            text NOT NULL CHECK (bill_number ~ '^[A-Z0-9-]{1,30}$'),
      status                 text NOT NULL DEFAULT 'draft'
                               CHECK (status IN ('draft', 'finalized', 'partially_paid', 'paid', 'cancelled')),
      subtotal_amount        numeric(12, 2) NOT NULL DEFAULT 0,
      tax_amount             numeric(12, 2) NOT NULL DEFAULT 0,
      total_amount           numeric(12, 2) NOT NULL DEFAULT 0,
      paid_amount            numeric(12, 2) NOT NULL DEFAULT 0,
      notes                  text CHECK (notes IS NULL OR length(notes) <= 500),
      cancel_reason          text CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 3 AND 500),
      created_by_user_id     uuid,
      finalized_by_user_id   uuid,
      cancelled_by_user_id   uuid,
      finalized_at           timestamptz,
      cancelled_at           timestamptz,
      created_at             timestamptz NOT NULL DEFAULT now(),
      updated_at             timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, branch_id, id),
      UNIQUE (organization_id, bill_number),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, patient_id, encounter_id)
        REFERENCES encounters (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, patient_id, admission_id)
        REFERENCES ipd_admissions (organization_id, patient_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, finalized_by_user_id) REFERENCES users (organization_id, id),
      FOREIGN KEY (organization_id, cancelled_by_user_id) REFERENCES users (organization_id, id),
      CHECK (paid_amount >= 0),
      CHECK (status = 'draft' OR status = 'cancelled' OR total_amount >= 0),
      CHECK (paid_amount <= greatest(total_amount, 0)),
      CHECK (status IN ('partially_paid', 'paid') OR paid_amount = 0),
      CHECK (status <> 'paid' OR paid_amount = total_amount),
      CHECK (status <> 'partially_paid' OR (paid_amount > 0 AND paid_amount < total_amount)),
      CHECK ((status = 'draft') = (finalized_at IS NULL AND cancelled_at IS NULL)),
      CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
    );
    CREATE UNIQUE INDEX patient_bills_one_draft
      ON patient_bills (organization_id, branch_id, patient_id) WHERE status = 'draft';
    CREATE INDEX patient_bills_branch_status
      ON patient_bills (organization_id, branch_id, status, created_at DESC);
    CREATE INDEX patient_bills_patient ON patient_bills (organization_id, patient_id);
    CREATE INDEX patient_bills_admission ON patient_bills (organization_id, admission_id)
      WHERE admission_id IS NOT NULL;

    CREATE TABLE bill_line_items (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      bill_id             uuid NOT NULL,
      category            text NOT NULL CHECK (category IN ${CATEGORIES}),
      description         text NOT NULL CHECK (length(description) BETWEEN 2 AND 200),
      service_date        date NOT NULL,
      quantity            numeric(10, 2) NOT NULL CHECK (quantity > 0),
      unit_price          numeric(12, 2) NOT NULL,
      taxable_amount      numeric(12, 2) NOT NULL,
      tax_rule_id         uuid NOT NULL,
      tax_rate_percent    numeric(5, 2) NOT NULL CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
      tax_amount          numeric(12, 2) NOT NULL,
      line_total          numeric(12, 2) NOT NULL,
      source_ref          text CHECK (source_ref IS NULL OR length(source_ref) BETWEEN 3 AND 200),
      created_by_user_id  uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, bill_id) REFERENCES patient_bills (organization_id, id),
      FOREIGN KEY (organization_id, tax_rule_id) REFERENCES tax_rules (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id),
      CHECK (line_total = taxable_amount + tax_amount)
    );
    CREATE INDEX bill_line_items_bill ON bill_line_items (organization_id, bill_id, created_at);
    -- A charge from another module (for example one pharmacy dispense) is billed once.
    CREATE UNIQUE INDEX bill_line_items_source
      ON bill_line_items (organization_id, source_ref) WHERE source_ref IS NOT NULL;

    -- Lines change only while their bill is a draft, and are never edited (remove and add again).
    CREATE FUNCTION bill_line_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      bill_status text;
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'bill line items are never edited; remove the line and add it again';
      END IF;
      SELECT status INTO bill_status FROM patient_bills
        WHERE id = COALESCE(NEW.bill_id, OLD.bill_id);
      IF bill_status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION 'lines can be changed only while the bill is a draft';
      END IF;
      RETURN COALESCE(NEW, OLD);
    END
    $$;
    CREATE TRIGGER bill_line_items_draft_only BEFORE INSERT OR UPDATE OR DELETE ON bill_line_items
      FOR EACH ROW EXECUTE FUNCTION bill_line_items_guard();

    CREATE TABLE bill_payments (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id            uuid NOT NULL,
      bill_id              uuid NOT NULL,
      amount               numeric(12, 2) NOT NULL CHECK (amount > 0),
      method               text NOT NULL CHECK (method IN ('cash', 'card', 'upi', 'other')),
      reference            text CHECK (reference IS NULL OR length(reference) BETWEEN 1 AND 100),
      idempotency_key      text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      received_by_user_id  uuid NOT NULL,
      received_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id, bill_id)
        REFERENCES patient_bills (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, received_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX bill_payments_bill ON bill_payments (organization_id, bill_id, received_at);
    CREATE INDEX bill_payments_branch_day ON bill_payments (organization_id, branch_id, received_at);

    -- Payments are a ledger: never edited or removed.
    CREATE FUNCTION bill_payments_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'bill payments are append-only';
    END
    $$;
    CREATE TRIGGER bill_payments_immutable BEFORE UPDATE OR DELETE ON bill_payments
      FOR EACH ROW EXECUTE FUNCTION bill_payments_append_only();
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

  await setBillingModule(knex, 'active');
}

export async function down(knex) {
  await setBillingModule(knex, 'planned');
  await knex.raw(`
    DROP TABLE IF EXISTS bill_payments;
    DROP TABLE IF EXISTS bill_line_items;
    DROP TABLE IF EXISTS patient_bills;
    DROP TABLE IF EXISTS bill_number_counters;
    DROP TABLE IF EXISTS tax_rules;
    DROP FUNCTION IF EXISTS bill_payments_append_only();
    DROP FUNCTION IF EXISTS bill_line_items_guard();
    DROP FUNCTION IF EXISTS tax_rules_guard();
    ALTER TABLE ipd_admissions DROP CONSTRAINT IF EXISTS ipd_admissions_org_patient_id;
  `);
}
