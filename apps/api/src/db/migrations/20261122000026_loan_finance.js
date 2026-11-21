/**
 * Migration 26: loans and salary advances, end to end (owner decisions 2026-11-21, OD-8).
 *
 * - organizations: the owner switches loans and salary advances on or off separately, and sets the
 *   most HR may approve for each (paise). Off by default: nothing can be requested until switched on.
 * - employee_claims: HR approves an amount (up to the limit in force) and a number of months; the
 *   fixed monthly instalment and the limit are stored on the request, so later changes to settings
 *   never change a loan already given. A finance user records the single payout (expected date, then
 *   paid date and bank reference). Suntek never moves money.
 * - Role `finance_manager` is allowed in user_role_assignments.
 * - claim_repayments: append-only. A payroll deduction is written when the payroll run is approved
 *   (at most one per request per payroll month); manual repayments recorded by HR are kept too.
 */

const ROLES_V2 = [
  'organization_owner',
  'organization_admin',
  'clinic_manager',
  'receptionist',
  'doctor',
  'nurse',
  'hr_manager',
  'payroll_manager',
  'department_manager',
  'employee',
  'team_leader',
];
const roleCheck = (roles) =>
  `ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check;
   ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check
     CHECK (role_key IN (${roles.map((r) => `'${r}'`).join(', ')}));`;

const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(roleCheck([...ROLES_V2, 'finance_manager']));
  await knex.raw(`
    ALTER TABLE organizations
      ADD COLUMN loans_enabled boolean NOT NULL DEFAULT false,
      ADD COLUMN advances_enabled boolean NOT NULL DEFAULT false,
      ADD COLUMN loan_hr_limit numeric(15,0) CHECK (loan_hr_limit >= 0),
      ADD COLUMN advance_hr_limit numeric(15,0) CHECK (advance_hr_limit >= 0);

    ALTER TABLE employee_claims
      ADD CONSTRAINT employee_claims_organization_id_id_key UNIQUE (organization_id, id),
      ADD COLUMN approved_months integer CHECK (approved_months BETWEEN 1 AND 120),
      ADD COLUMN instalment_amount numeric(15,0) CHECK (instalment_amount > 0),
      ADD COLUMN approval_limit numeric(15,0),
      ADD COLUMN payment_status text CHECK (payment_status IN ('awaiting_payment', 'scheduled', 'paid')),
      ADD COLUMN expected_payment_date date,
      ADD COLUMN paid_on date,
      ADD COLUMN payment_reference text CHECK (length(payment_reference) <= 100),
      ADD COLUMN payment_recorded_by_user_id uuid,
      ADD COLUMN payment_recorded_at timestamptz,
      ADD COLUMN repayment_start date,
      ADD CONSTRAINT employee_claims_org_payment_recorded_by_fkey
        FOREIGN KEY (organization_id, payment_recorded_by_user_id) REFERENCES users (organization_id, id),
      ADD CONSTRAINT employee_claims_paid_has_details
        CHECK (payment_status IS DISTINCT FROM 'paid' OR (paid_on IS NOT NULL AND repayment_start IS NOT NULL));

    ALTER TABLE payroll_items
      ADD CONSTRAINT payroll_items_organization_id_id_key UNIQUE (organization_id, id);

    CREATE TABLE claim_repayments (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      claim_id             uuid NOT NULL,
      employee_id          uuid NOT NULL,
      amount               numeric(15,0) NOT NULL CHECK (amount > 0),
      source               text NOT NULL CHECK (source IN ('payroll', 'manual')),
      period_start         date,
      payroll_run_id       uuid,
      payroll_item_id      uuid,
      recorded_by_user_id  uuid,
      created_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (claim_id, period_start),
      CHECK (source = 'manual' OR (period_start IS NOT NULL AND payroll_run_id IS NOT NULL AND payroll_item_id IS NOT NULL)),
      FOREIGN KEY (organization_id, claim_id) REFERENCES employee_claims (organization_id, id),
      FOREIGN KEY (organization_id, employee_id) REFERENCES employees (organization_id, id),
      FOREIGN KEY (organization_id, payroll_run_id) REFERENCES payroll_runs (organization_id, id),
      FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items (organization_id, id),
      FOREIGN KEY (organization_id, recorded_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX claim_repayments_claim ON claim_repayments (organization_id, claim_id);

    CREATE FUNCTION claim_repayments_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'claim_repayments is append-only';
    END $$;
    CREATE TRIGGER claim_repayments_no_change
      BEFORE UPDATE OR DELETE ON claim_repayments
      FOR EACH ROW EXECUTE FUNCTION claim_repayments_append_only();

    ALTER TABLE claim_repayments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE claim_repayments FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON claim_repayments
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  // Never delete role assignments to make a rollback pass.
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  const { rows } = await knex.raw(
    "SELECT count(*)::int AS n FROM user_role_assignments WHERE role_key = 'finance_manager'",
  );
  if (rows[0].n > 0) {
    throw new Error(
      `${rows[0].n} finance_manager role assignment(s) exist; reassign them before rolling back migration 26`,
    );
  }
  await knex.raw(roleCheck(ROLES_V2));
  await knex.raw(`
    DROP TABLE IF EXISTS claim_repayments;
    DROP FUNCTION IF EXISTS claim_repayments_append_only();
    ALTER TABLE payroll_items DROP CONSTRAINT IF EXISTS payroll_items_organization_id_id_key;
    ALTER TABLE employee_claims
      DROP CONSTRAINT IF EXISTS employee_claims_paid_has_details,
      DROP CONSTRAINT IF EXISTS employee_claims_org_payment_recorded_by_fkey,
      DROP COLUMN IF EXISTS repayment_start,
      DROP COLUMN IF EXISTS payment_recorded_at,
      DROP COLUMN IF EXISTS payment_recorded_by_user_id,
      DROP COLUMN IF EXISTS payment_reference,
      DROP COLUMN IF EXISTS paid_on,
      DROP COLUMN IF EXISTS expected_payment_date,
      DROP COLUMN IF EXISTS payment_status,
      DROP COLUMN IF EXISTS approval_limit,
      DROP COLUMN IF EXISTS instalment_amount,
      DROP COLUMN IF EXISTS approved_months,
      DROP CONSTRAINT IF EXISTS employee_claims_organization_id_id_key;
    ALTER TABLE organizations
      DROP COLUMN IF EXISTS advance_hr_limit,
      DROP COLUMN IF EXISTS loan_hr_limit,
      DROP COLUMN IF EXISTS advances_enabled,
      DROP COLUMN IF EXISTS loans_enabled;
  `);
}
