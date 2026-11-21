/**
 * Migration 25: employee sign-in codes over WhatsApp (owner decision 2026-11-21).
 *
 * - organizations.otp_sms_fallback: when WhatsApp cannot deliver a code, send it by SMS instead.
 *   Owners and Suntek platform admins can switch it. On by default so nobody is locked out while
 *   WhatsApp is being set up; an owner can turn it off to avoid SMS costs.
 * - otp_challenges.channel: how the code was delivered ('whatsapp', 'sms' or 'demo'), for support
 *   and cost reporting. Never holds the code.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE organizations
      ADD COLUMN otp_sms_fallback boolean NOT NULL DEFAULT true;
    ALTER TABLE otp_challenges
      ADD COLUMN channel text CHECK (channel IN ('whatsapp', 'sms', 'demo'));
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE otp_challenges DROP COLUMN IF EXISTS channel;
    ALTER TABLE organizations DROP COLUMN IF EXISTS otp_sms_fallback;
  `);
}
