import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { validate } from '../../../../core/validate.js';
import { AppError } from '../../../../core/errors.js';
import { maskMobile, mobileSchema } from '../../../../core/phone.js';
import { rateLimit } from '../../../../core/rate-limit.js';
import { SmsNotConfiguredError } from '../../../../integrations/sms/index.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { upsertContact } from '../patients/service.js';
import {
  patientReadOnlyError,
  productWriteAllowed,
} from '../../../../shared/subscriptions/gate.js';
import {
  allCodesOnScreen,
  stagingCodesEnabled,
  isSampleNumber,
} from '../../../../core/staging-codes.js';

/**
 * Patient phone number change with OTP verification (Suntek Part 2 §12).
 *
 * - The code is sent to the NEW number and bound to (patient account, purpose 'phone_change', exact
 *   normalized number). It expires, allows 5 wrong attempts, has a resend cooldown and per-number,
 *   per-account and per-IP limits, and is stored only as an HMAC.
 * - Typing a number changes nothing. Only a correct code changes it, in ONE transaction: the account's
 *   sign-in number, and at every hospital the patient joined a verified contact for the new number with
 *   the same profiles and relationships. If anything fails, the old number stays exactly as it was.
 * - The old number's links are revoked only when the patient asks to remove it ("replace"); otherwise
 *   family members who share it keep using it. Patients are never merged because numbers match.
 * - Audit at each hospital: requested, failed, verified, replaced. Phone numbers are masked there.
 */
const TTL_SECONDS = 300;
const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;
const MAX_PER_WINDOW = 5;
const PURPOSE = 'phone_change';

const invalidCode = () =>
  new AppError(400, 'OTP_INVALID', 'The code is incorrect or has expired. Request a new code.');

/** Runs the following statements as one organization (RLS enforced) inside the same transaction. */
const asTenant = (trx, organizationId) =>
  trx.raw(
    "SELECT set_config('app.current_organization_id', ?, true), set_config('app.rls_bypass', 'off', true)",
    [organizationId],
  );
/** Account-level tables (patient_accounts, memberships) are not tenant-owned. */
const asSystem = (trx) =>
  trx.raw(
    "SELECT set_config('app.current_organization_id', '', true), set_config('app.rls_bypass', 'on', true)",
  );

export function registerPhoneChangeRoutes(router, { db, config, sms, rateLimitStore }) {
  const otpKey = config.APP_SECRET_KEY || 'development-only-otp-key';
  const digest = (id, code) =>
    createHmac('sha256', otpKey).update(`${PURPOSE}:${id}:${code}`).digest();
  const limit = (prefix, max, key) =>
    rateLimit({ store: rateLimitStore, prefix, limit: max, windowSec: 900, key });
  const byIp = limit('pat-phone-ip', 20, (r) => r.ip ?? 'unknown');
  const byAccount = limit('pat-phone-acct', 15, (r) => r.patient?.accountId ?? 'none');

  const memberships = (trx, accountId) =>
    trx('patient_account_clinics')
      .where({ account_id: accountId })
      .select('organization_id', 'contact_id');

  /** Audits an event at every hospital the account joined (masked numbers only). */
  async function auditAll(trx, req, orgs, action, metadata) {
    for (const m of orgs) {
      await asTenant(trx, m.organization_id);
      await recordAudit(trx, {
        organizationId: m.organization_id,
        action,
        entityType: 'contact',
        entityId: m.contact_id,
        ip: req.ip ?? null,
        requestId: req.id,
        metadata,
      });
    }
    await asSystem(trx);
  }

  router.post('/phone/request', byIp, byAccount, async (req, res) => {
    const { phone } = validate(z.object({ phone: mobileSchema }).strict(), req.body);
    if (phone === req.patient.phone) {
      throw new AppError(400, 'SAME_NUMBER', 'This is already your number.');
    }
    if (
      stagingCodesEnabled(config) &&
      (allCodesOnScreen(config) || isSampleNumber(phone) || isSampleNumber(req.patient.phone))
    ) {
      throw new AppError(403, 'SAMPLE_NUMBER', 'Numbers cannot be changed on demo accounts.');
    }
    await db.transaction(async (trx) => {
      await asSystem(trx);
      const orgs = await memberships(trx, req.patient.accountId);
      // A change touches every joined hospital, so it waits while any of them is read-only.
      for (const m of orgs) {
        await asTenant(trx, m.organization_id);
        const gate = await productWriteAllowed(trx, {
          config,
          organizationId: m.organization_id,
          productCode: 'SUNTEK_OPS',
          where: 'patient_phone_change',
          logger: req.log,
        });
        if (!gate.allowed) throw patientReadOnlyError(gate);
      }
      await asSystem(trx);

      // Limits per target number (all purposes, so SMS can't be pumped to one number) and cooldown.
      const recent = await trx('patient_account_otps')
        .where({ phone_e164: phone })
        .where('created_at', '>', trx.raw("now() - interval '15 minutes'"))
        .orderBy('created_at', 'desc')
        .select('created_at');
      if (recent.length >= MAX_PER_WINDOW) {
        throw new AppError(
          429,
          'OTP_RATE_LIMITED',
          'Too many codes requested. Try again in 15 minutes.',
        );
      }
      if (
        recent[0] &&
        Date.now() - new Date(recent[0].created_at).getTime() < COOLDOWN_SECONDS * 1000
      ) {
        throw new AppError(
          429,
          'OTP_COOLDOWN',
          `Please wait ${COOLDOWN_SECONDS} seconds before requesting another code.`,
        );
      }
      // Only the newest phone-change code of this account is valid (any number).
      await trx('patient_account_otps')
        .where({ account_id: req.patient.accountId, purpose: PURPOSE })
        .whereNull('consumed_at')
        .update({ consumed_at: trx.fn.now() });
      const id = randomUUID();
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await trx('patient_account_otps').insert({
        id,
        phone_e164: phone,
        purpose: PURPOSE,
        account_id: req.patient.accountId,
        code_hash: digest(id, code).toString('hex'),
        expires_at: new Date(Date.now() + TTL_SECONDS * 1000),
        ip: req.ip ?? null,
      });
      await auditAll(trx, req, orgs, 'portal.phone_change_requested', { to: maskMobile(phone) });
      try {
        await sms.sendOtp({ to: phone, code, purpose: 'patient_phone_change' });
      } catch (err) {
        // Throwing rolls everything back, so no unusable code is left.
        if (err instanceof SmsNotConfiguredError) {
          throw new AppError(
            503,
            'SMS_NOT_CONFIGURED',
            'SMS is not set up yet. Please ask at the reception.',
          );
        }
        throw new AppError(502, 'SMS_SEND_FAILED', 'Could not send the SMS. Please try again.');
      }
    });
    res.status(202).json({ sentTo: maskMobile(phone), expiresInSeconds: TTL_SECONDS });
  });

  router.post('/phone/verify', byIp, byAccount, async (req, res) => {
    const body = validate(
      z
        .object({
          phone: mobileSchema,
          code: z.string().regex(/^\d{6}$/),
          // true = replace: the old number is removed from the profiles (default). false = keep it too.
          removeOldNumber: z.boolean().default(true),
        })
        .strict(),
      req.body,
    );
    const accountId = req.patient.accountId;
    const outcome = await db.transaction(async (trx) => {
      await asSystem(trx);
      const orgs = await memberships(trx, accountId);
      // Bound to this account, this purpose and this exact number: a code for another number or
      // another account is simply not found.
      const challenge = await trx('patient_account_otps')
        .where({ account_id: accountId, purpose: PURPOSE, phone_e164: body.phone })
        .whereNull('consumed_at')
        .orderBy('created_at', 'desc')
        .forUpdate()
        .first();
      if (!challenge) return { error: invalidCode() };
      if (new Date(challenge.expires_at) <= new Date()) {
        return {
          error: new AppError(400, 'OTP_EXPIRED', 'This code has expired. Request a new code.'),
        };
      }
      if (challenge.attempts >= MAX_ATTEMPTS) {
        return {
          error: new AppError(
            429,
            'OTP_TOO_MANY_ATTEMPTS',
            'Too many wrong attempts. Request a new code.',
          ),
        };
      }
      const expected = Buffer.from(challenge.code_hash, 'hex');
      const actual = digest(challenge.id, body.code);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        // The failed attempt is committed (separate outcome below); nothing else changes.
        return { wrong: challenge.id, orgs };
      }
      await trx('patient_account_otps')
        .where({ id: challenge.id })
        .update({ consumed_at: trx.fn.now() });

      const taken = await trx('patient_accounts')
        .where({ phone_e164: body.phone })
        .whereNot({ id: accountId })
        .first('id');
      if (taken) {
        return {
          error: new AppError(
            409,
            'PHONE_IN_USE',
            'This number already has its own patient account. Sign in with that number instead.',
          ),
          commit: true,
        };
      }
      const old = await trx('patient_accounts')
        .where({ id: accountId })
        .forUpdate()
        .first('phone_e164');
      await trx('patient_accounts').where({ id: accountId }).update({ phone_e164: body.phone });

      for (const m of orgs) {
        await asTenant(trx, m.organization_id);
        const contact = await upsertContact(trx, m.organization_id, body.phone, { verified: true });
        const links = await trx('contact_patient_links')
          .where({ organization_id: m.organization_id, contact_id: m.contact_id })
          .whereNot({ authorization_status: 'revoked' })
          .select('patient_id', 'relationship', 'authorization_status');
        for (const l of links) {
          await trx('contact_patient_links')
            .insert({
              organization_id: m.organization_id,
              contact_id: contact.id,
              patient_id: l.patient_id,
              relationship: l.relationship,
              authorization_status: l.authorization_status,
              authorized_at: l.authorization_status === 'authorized' ? trx.fn.now() : null,
              created_via: 'portal',
            })
            .onConflict(['contact_id', 'patient_id'])
            .ignore();
        }
        if (body.removeOldNumber && links.length) {
          await trx('contact_patient_links')
            .where({ organization_id: m.organization_id, contact_id: m.contact_id })
            .whereIn(
              'patient_id',
              links.map((l) => l.patient_id),
            )
            .whereNot({ authorization_status: 'revoked' })
            .update({ authorization_status: 'revoked', revoked_reason: 'number_replaced' });
        }
        await recordAudit(trx, {
          organizationId: m.organization_id,
          action: body.removeOldNumber ? 'portal.phone_replaced' : 'portal.phone_added',
          entityType: 'contact',
          entityId: contact.id,
          ip: req.ip ?? null,
          requestId: req.id,
          metadata: {
            from: maskMobile(old.phone_e164),
            to: maskMobile(body.phone),
            profiles: links.length,
            oldNumberRemoved: body.removeOldNumber,
          },
        });
        await asSystem(trx);
        await trx('patient_account_clinics')
          .where({ account_id: accountId, organization_id: m.organization_id })
          .update({ contact_id: contact.id });
      }
      return { ok: true, clinics: orgs.length };
    });

    if (outcome.wrong) {
      // Count the failed attempt in its own committed transaction and audit it.
      await db.transaction(async (trx) => {
        await asSystem(trx);
        await trx('patient_account_otps').where({ id: outcome.wrong }).increment('attempts', 1);
        await auditAll(trx, req, outcome.orgs, 'portal.phone_change_failed', {
          to: maskMobile(body.phone),
        });
      });
      throw invalidCode();
    }
    if (outcome.error) throw outcome.error;
    res.json({ phone: maskMobile(body.phone), verified: true, clinics: outcome.clinics });
  });
}
