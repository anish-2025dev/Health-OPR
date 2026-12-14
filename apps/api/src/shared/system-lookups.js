import { withSystem } from '../core/db.js';

/**
 * Named system lookups (plan rule 1, M4f): the only way product code reads across hospitals before
 * a tenant is known. Products never import `withSystem`; each lookup here runs one fixed query with
 * the RLS bypass and returns only the fields its callers need. Adding a lookup needs the owner's
 * review; `tests/integration/system-lookups.test.js` checks every lookup returns nothing more.
 *
 * | Lookup                              | Returns                          | Callers                       |
 * | ----------------------------------- | -------------------------------- | ----------------------------- |
 * | activeOrganizationBySlug            | id, name, slug                   | OPR portal, patient accounts  |
 * | organizationIdBySlug (any status)   | id                               | patient accounts (leave)      |
 * | activeOrganizationsByIds            | id, name, slug                   | patient accounts (list)       |
 * | clinicByTrackingCode                | organizationId, organizationName | OPR queue tracking page       |
 * | whatsappChannelOrganization         | organizationId                   | OPR WhatsApp webhook          |
 * | whatsappNumberTakenElsewhere        | boolean                          | OPR WhatsApp channel settings |
 * | stuckWhatsAppEvents                 | id, organizationId               | OPR WhatsApp retry sweep      |
 * | activeOrganizationsForJobs          | id, timezone                     | HRS task reminders job        |
 * | organizationsWithExpiredClaimFiles  | organization ids                 | HRS claim file retention job  |
 */

/** An active hospital by its public code (slug). */
export const activeOrganizationBySlug = (db, slug) =>
  withSystem(db, (trx) =>
    trx('organizations').where({ slug, status: 'active' }).first('id', 'name', 'slug'),
  );

/** A hospital's id by its code, whatever its status. */
export const organizationIdBySlug = (db, slug) =>
  withSystem(db, (trx) => trx('organizations').where({ slug }).first('id'));

/** The active hospitals among `ids`. */
export const activeOrganizationsByIds = (db, ids) =>
  ids.length === 0
    ? Promise.resolve([])
    : withSystem(db, (trx) =>
        trx('organizations')
          .whereIn('id', ids)
          .where({ status: 'active' })
          .select('id', 'name', 'slug'),
      );

/** The active hospital a queue tracking code belongs to. */
export const clinicByTrackingCode = (db, code) =>
  withSystem(db, async (trx) => {
    const row = await trx('queue_entries as q')
      .join('organizations as o', 'o.id', 'q.organization_id')
      .where({ 'q.tracking_code': code, 'o.status': 'active' })
      .first('q.organization_id', 'o.name as organization_name');
    return row
      ? { organizationId: row.organization_id, organizationName: row.organization_name }
      : null;
  });

/** The hospital that owns a WhatsApp phone-number ID. */
export const whatsappChannelOrganization = (db, phoneNumberId) =>
  withSystem(db, async (trx) => {
    const row = await trx('whatsapp_channels')
      .where({ phone_number_id: phoneNumberId })
      .first('organization_id');
    return row ? { organizationId: row.organization_id } : null;
  });

/** Whether another hospital already uses this WhatsApp phone-number ID. */
export const whatsappNumberTakenElsewhere = (db, phoneNumberId, organizationId) =>
  withSystem(db, async (trx) =>
    Boolean(
      await trx('whatsapp_channels')
        .where({ phone_number_id: phoneNumberId })
        .whereNot({ organization_id: organizationId })
        .first('id'),
    ),
  );

/** Incoming WhatsApp events stuck in "received" for over a minute, across hospitals. */
export const stuckWhatsAppEvents = (db, limit = 50) =>
  withSystem(db, async (trx) => {
    const rows = await trx('whatsapp_inbound_events')
      .where({ status: 'received' })
      .where('received_at', '<', trx.raw("now() - interval '1 minute'"))
      .limit(limit)
      .select('id', 'organization_id');
    return rows.map((r) => ({ id: r.id, organizationId: r.organization_id }));
  });

/** Active hospitals with their time zones, for jobs that run per hospital. */
export const activeOrganizationsForJobs = (db) =>
  withSystem(db, (trx) =>
    trx('organizations').where({ status: 'active' }).select('id', 'timezone'),
  );

/** Hospitals with claim files whose retention ended by `now` (ids only). */
export const organizationsWithExpiredClaimFiles = (db, now) =>
  withSystem(db, async (trx) =>
    (
      await trx('claim_attachments')
        .whereNull('deleted_at')
        .where('delete_after', '<=', now)
        .distinct('organization_id')
    ).map((r) => r.organization_id),
  );
