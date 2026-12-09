import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTenant, setupTestApp, sys } from './helpers.js';
import * as lookups from '../../src/shared/system-lookups.js';

// Plan rule 1 (M4f): each named system lookup returns only the fields listed for it, and nothing
// for a hospital that is not active where it says "active". Fictional data only. The queue tracking
// lookup and the two jobs are also covered end to end (patients, claim-attachments and task-review
// tests).
const { db } = setupTestApp();
const s = randomUUID().slice(0, 6);
const PHONE_NUMBER_ID = `9${Date.now()}`.slice(0, 15);
let active;
let suspended;

const keys = (row) => Object.keys(row).sort();

beforeAll(async () => {
  active = await createTenant(db, `lka${s}`);
  suspended = await createTenant(db, `lks${s}`);
  await sys(db, async (x) => {
    await x('organizations')
      .where({ id: suspended.organization.id })
      .update({ status: 'suspended' });
    await x('whatsapp_channels').insert({
      organization_id: active.organization.id,
      phone_number_id: PHONE_NUMBER_ID,
      status: 'active',
    });
    await x('whatsapp_inbound_events').insert({
      organization_id: active.organization.id,
      provider_message_id: `wamid.lookup-${s}`,
      from_phone: '+919800000001',
      received_at: x.raw("now() - interval '5 minutes'"),
    });
  });
});
afterAll(async () => {
  await sys(db, (x) =>
    x('whatsapp_inbound_events')
      .where({ provider_message_id: `wamid.lookup-${s}` })
      .delete(),
  );
  await db.destroy();
});

describe('named system lookups return only their listed fields', () => {
  it('activeOrganizationBySlug: id, name, slug; nothing for a suspended hospital', async () => {
    const org = await lookups.activeOrganizationBySlug(db, active.organization.slug);
    expect(keys(org)).toEqual(['id', 'name', 'slug']);
    expect(org.id).toBe(active.organization.id);
    expect(await lookups.activeOrganizationBySlug(db, suspended.organization.slug)).toBeUndefined();
  });

  it('organizationIdBySlug: id only, whatever the status', async () => {
    const org = await lookups.organizationIdBySlug(db, suspended.organization.slug);
    expect(org).toEqual({ id: suspended.organization.id });
  });

  it('activeOrganizationsByIds: id, name, slug of the active ones only', async () => {
    const rows = await lookups.activeOrganizationsByIds(db, [
      active.organization.id,
      suspended.organization.id,
    ]);
    expect(rows.map(keys)).toEqual([['id', 'name', 'slug']]);
    expect(rows[0].id).toBe(active.organization.id);
    expect(await lookups.activeOrganizationsByIds(db, [])).toEqual([]);
  });

  it('clinicByTrackingCode: nothing for an unknown code', async () => {
    expect(await lookups.clinicByTrackingCode(db, 'AAAAAAAAAAAAAAAA')).toBeNull();
  });

  it('whatsappChannelOrganization and whatsappNumberTakenElsewhere', async () => {
    expect(await lookups.whatsappChannelOrganization(db, PHONE_NUMBER_ID)).toEqual({
      organizationId: active.organization.id,
    });
    expect(await lookups.whatsappChannelOrganization(db, '1')).toBeNull();
    expect(
      await lookups.whatsappNumberTakenElsewhere(db, PHONE_NUMBER_ID, suspended.organization.id),
    ).toBe(true);
    expect(
      await lookups.whatsappNumberTakenElsewhere(db, PHONE_NUMBER_ID, active.organization.id),
    ).toBe(false);
  });

  it('stuckWhatsAppEvents: id and organizationId only', async () => {
    const rows = await lookups.stuckWhatsAppEvents(db, 50);
    const mine = rows.filter((r) => r.organizationId === active.organization.id);
    expect(mine.length).toBeGreaterThan(0);
    for (const r of rows) expect(keys(r)).toEqual(['id', 'organizationId']);
  });

  it('activeOrganizationsForJobs: id and timezone of active hospitals only', async () => {
    const rows = await lookups.activeOrganizationsForJobs(db);
    for (const r of rows) expect(keys(r)).toEqual(['id', 'timezone']);
    expect(rows.map((r) => r.id)).toContain(active.organization.id);
    expect(rows.map((r) => r.id)).not.toContain(suspended.organization.id);
  });

  it('organizationsWithExpiredClaimFiles: organization ids only', async () => {
    const ids = await lookups.organizationsWithExpiredClaimFiles(db, new Date());
    for (const id of ids) expect(typeof id).toBe('string');
  });
});
