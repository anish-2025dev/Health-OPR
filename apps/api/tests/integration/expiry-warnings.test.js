import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTenant, setupTestApp, sys } from './helpers.js';
import { runExpiryWarnings } from '../../src/modules/subscriptions/expiry-warnings.js';
import { createMemorySms, SmsNotConfiguredError } from '../../src/integrations/sms/index.js';

// 3-day subscription expiry warning (Suntek Part 2 §9). Fictional data only.
const { db } = setupTestApp();
const DAY = 86_400_000;
let seq = 0;

/** An organization whose HRMS subscription expires `days` from now, with owner phone `phone`. */
async function orgExpiringIn(days, phone) {
  const t = await createTenant(db, `exp${++seq}`, { products: ['SUNTEK_MGT'] });
  await sys(db, async (x) => {
    await x('organization_subscriptions')
      .where({ organization_id: t.organization.id })
      .update({ expires_at: new Date(Date.now() + days * DAY) });
    if (phone) await x('users').where({ id: t.owner.id }).update({ phone_e164: phone });
  });
  return t;
}
const warnings = (t) =>
  sys(db, (x) => x('subscription_notifications').where({ organization_id: t.organization.id }));
const textsTo = (sms, phone) =>
  sms.sent.filter((m) => m.to === phone && m.purpose === 'subscription_expiry');

beforeAll(async () => {
  // Only this file's organizations should be due: push any other test data out of the window.
  await sys(db, (x) =>
    x('organization_subscriptions')
      .where('expires_at', '<=', new Date(Date.now() + 4 * DAY))
      .where('expires_at', '>', new Date())
      .update({ expires_at: new Date(Date.now() + 365 * DAY) }),
  );
});
afterAll(() => db.destroy());

describe('3-day expiry warning', () => {
  it('warns each owner once by SMS; a second run sends nothing', async () => {
    const t = await orgExpiringIn(2, '+919855500001');
    const sms = createMemorySms();
    await runExpiryWarnings({ db, sms });
    expect(textsTo(sms, '+919855500001')).toHaveLength(1);
    expect(textsTo(sms, '+919855500001')[0].variables).toMatchObject({ product: 'Suntek-HRS' });
    await runExpiryWarnings({ db, sms });
    expect(textsTo(sms, '+919855500001')).toHaveLength(1);
    expect(await warnings(t)).toMatchObject([{ status: 'sent', recipients: 1, attempts: 1 }]);
    const audit = await sys(db, (x) =>
      x('audit_logs').where({
        organization_id: t.organization.id,
        action: 'subscription.expiry_warning',
      }),
    );
    expect(audit).toHaveLength(1);
  });

  it('two runs at the same time still send exactly one warning', async () => {
    await orgExpiringIn(2.5, '+919855500002');
    const sms = createMemorySms();
    await Promise.all([runExpiryWarnings({ db, sms }), runExpiryWarnings({ db, sms })]);
    expect(textsTo(sms, '+919855500002')).toHaveLength(1);
  });

  it('does not warn outside the 3-day window or for suspended subscriptions', async () => {
    await orgExpiringIn(10, '+919855500003');
    const suspended = await orgExpiringIn(1, '+919855500004');
    await sys(db, (x) =>
      x('organization_subscriptions')
        .where({ organization_id: suspended.organization.id })
        .update({ status: 'suspended' }),
    );
    const sms = createMemorySms();
    await runExpiryWarnings({ db, sms });
    expect(textsTo(sms, '+919855500003')).toHaveLength(0);
    expect(textsTo(sms, '+919855500004')).toHaveLength(0);
  });

  it('records "no channel" without a template or without an owner phone number', async () => {
    const noTemplate = await orgExpiringIn(2, '+919855500005');
    const noPhone = await orgExpiringIn(2, null);
    const unconfigured = {
      async sendSubscriptionExpiry() {
        throw new SmsNotConfiguredError('MSG91_SUBSCRIPTION_EXPIRY_TEMPLATE_ID is not set');
      },
    };
    await runExpiryWarnings({ db, sms: unconfigured });
    expect(await warnings(noTemplate)).toMatchObject([
      { status: 'no_channel', last_error: 'expiry SMS template not configured' },
    ]);
    expect(await warnings(noPhone)).toMatchObject([
      { status: 'no_channel', last_error: 'no owner phone number on file' },
    ]);
  });

  it('retries a provider failure on a later run, and cancels a warning made stale by a renewal', async () => {
    const t = await orgExpiringIn(2, '+919855500006');
    let calls = 0;
    const flaky = {
      async sendSubscriptionExpiry() {
        calls += 1;
        throw new Error('provider timeout');
      },
    };
    await runExpiryWarnings({ db, sms: flaky });
    expect(calls).toBe(1); // tried once per run, not hammered
    expect(await warnings(t)).toMatchObject([{ status: 'failed', attempts: 1 }]);

    // Renewed before the retry: the old warning is cancelled, never sent.
    await sys(db, (x) =>
      x('organization_subscriptions')
        .where({ organization_id: t.organization.id })
        .update({ expires_at: new Date(Date.now() + 60 * DAY) }),
    );
    const sms = createMemorySms();
    await runExpiryWarnings({ db, sms });
    expect(textsTo(sms, '+919855500006')).toHaveLength(0);
    expect((await warnings(t))[0].status).toBe('cancelled');
  });
});
