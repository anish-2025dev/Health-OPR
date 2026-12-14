import { withSystem } from '../../core/db.js';
import { SmsNotConfiguredError } from '../../integrations/sms/index.js';
import { recordAudit } from '../audit/index.js';

/**
 * Three-day subscription expiry warning (Suntek Part 2 §9.1–9.2).
 *
 * Idempotent and safe to run on several servers or after a crash:
 * - a warning row is created once per (subscription, kind, expires_at) by a unique key; a renewal that
 *   changes expires_at allows a new warning for the new date and never re-sends the old one;
 * - rows are delivered under `FOR UPDATE SKIP LOCKED`, so two runs never send the same row;
 * - before sending, the subscription is re-read: if it was renewed, suspended or cancelled the
 *   warning is cancelled instead of sent.
 *
 * Channel: SMS to each active organization owner with a phone number, only when the
 * MSG91_SUBSCRIPTION_EXPIRY_TEMPLATE_ID template is configured; otherwise the row is `no_channel`.
 * Owners also see an in-app notice (computed from the expiry date, so it cannot be duplicated).
 */
export const WARNING_DAYS = 3;
export const MAX_ATTEMPTS = 5;
const KIND = 'expiry_3d';

const fmt = (date, timeZone) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(date),
  );

/** Creates the warning rows that are due. Returns how many were created. */
async function createDueWarnings(db, now) {
  const until = new Date(now.getTime() + WARNING_DAYS * 86_400_000);
  return withSystem(db, async (trx) => {
    const due = await trx('organization_subscriptions')
      .whereIn('status', ['trial', 'active'])
      .where('expires_at', '>', now)
      .where('expires_at', '<=', until)
      .select('id', 'organization_id', 'expires_at');
    if (!due.length) return 0;
    const inserted = await trx('subscription_notifications')
      .insert(
        due.map((s) => ({
          organization_id: s.organization_id,
          subscription_id: s.id,
          kind: KIND,
          expires_at: s.expires_at,
        })),
      )
      .onConflict(['subscription_id', 'kind', 'expires_at'])
      .ignore()
      .returning('id');
    return inserted.length;
  });
}

async function deliverOne(db, sms, logger, now, skipIds) {
  return withSystem(db, async (trx) => {
    const row = await trx('subscription_notifications')
      .whereIn('status', ['pending', 'failed'])
      .where('attempts', '<', MAX_ATTEMPTS)
      .where('kind', KIND)
      .whereNotIn('id', skipIds)
      .orderBy('created_at')
      .forUpdate()
      .skipLocked()
      .first();
    if (!row) return null;

    const sub = await trx('organization_subscriptions as s')
      .join('products as p', 'p.id', 's.product_id')
      .join('organizations as o', 'o.id', 's.organization_id')
      .where('s.id', row.subscription_id)
      .first('s.status', 's.expires_at', 'p.name as product', 'o.name as org', 'o.timezone');
    const stillDue =
      sub &&
      ['trial', 'active'].includes(sub.status) &&
      sub.expires_at &&
      new Date(sub.expires_at).getTime() === new Date(row.expires_at).getTime() &&
      new Date(sub.expires_at) > now;
    if (!stillDue) {
      await trx('subscription_notifications')
        .where({ id: row.id })
        .update({ status: 'cancelled', last_error: 'subscription changed before sending' });
      return { id: row.id, status: 'cancelled' };
    }

    const owners = await trx('users as u')
      .join('user_role_assignments as r', function joinRoles() {
        this.on('r.user_id', 'u.id').andOn('r.organization_id', 'u.organization_id');
      })
      .where({
        'u.organization_id': row.organization_id,
        'u.status': 'active',
        'r.role_key': 'organization_owner',
      })
      .whereNotNull('u.phone_e164')
      .distinct('u.phone_e164');

    let sent = 0;
    let lastError = null;
    let noChannel = owners.length === 0 ? 'no owner phone number on file' : null;
    for (const { phone_e164: to } of owners) {
      try {
        await sms.sendSubscriptionExpiry({
          to,
          variables: {
            org: sub.org,
            product: sub.product,
            date: fmt(sub.expires_at, sub.timezone),
          },
        });
        sent += 1;
      } catch (err) {
        if (err instanceof SmsNotConfiguredError) {
          noChannel = 'expiry SMS template not configured';
          break;
        }
        lastError = 'provider error';
        logger?.warn(
          { err: err.message, job: 'subscription_expiry_warnings' },
          'expiry SMS failed',
        );
      }
    }
    const status = noChannel
      ? 'no_channel'
      : sent === owners.length
        ? 'sent'
        : sent > 0
          ? 'partly_sent'
          : 'failed';
    await trx('subscription_notifications')
      .where({ id: row.id })
      .update({
        status,
        attempts: row.attempts + 1,
        recipients: sent,
        last_error: noChannel ?? lastError,
        sent_at: sent > 0 ? trx.fn.now() : null,
      });
    await recordAudit(trx, {
      organizationId: row.organization_id,
      action: 'subscription.expiry_warning',
      entityType: 'organization_subscription',
      entityId: row.subscription_id,
      metadata: { status, recipients: sent, product: sub.product, expiresAt: sub.expires_at },
    });
    return { id: row.id, status };
  });
}

/** One run of the job: create due warnings, then deliver every pending or retryable one. */
export async function runExpiryWarnings({ db, sms, logger, now = new Date() }) {
  const created = await createDueWarnings(db, now);
  const results = [];
  // Each row is tried at most once per run; failures are retried on later runs.
  const done = [];
  for (let i = 0; i < 500; i++) {
    const r = await deliverOne(db, sms, logger, now, done);
    if (!r) break;
    done.push(r.id);
    results.push(r);
  }
  return { created, results };
}
