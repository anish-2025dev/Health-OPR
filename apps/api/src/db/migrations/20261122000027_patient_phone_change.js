/**
 * Migration 27: patient phone number add/change verification (Suntek Part 2 §12).
 *
 * Patient OTPs become purpose-bound: `login` (sign-in, as before) or `phone_change`, which is also bound
 * to the signed-in patient account and to the exact new number (`phone_e164`). A sign-in can never use
 * a phone-change code and a phone-change code can never verify another number or account.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE patient_account_otps
      ADD COLUMN purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'phone_change')),
      ADD COLUMN account_id uuid REFERENCES patient_accounts (id) ON DELETE CASCADE,
      ADD CONSTRAINT patient_account_otps_change_has_account
        CHECK (purpose = 'login' OR account_id IS NOT NULL);
    CREATE INDEX patient_account_otps_change_idx
      ON patient_account_otps (account_id, purpose, created_at DESC);
  `);
}

export async function down(knex) {
  await knex.raw(`
    DELETE FROM patient_account_otps WHERE purpose <> 'login';
    DROP INDEX IF EXISTS patient_account_otps_change_idx;
    ALTER TABLE patient_account_otps
      DROP CONSTRAINT IF EXISTS patient_account_otps_change_has_account,
      DROP COLUMN IF EXISTS account_id,
      DROP COLUMN IF EXISTS purpose;
  `);
}
