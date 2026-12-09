import { withTenant } from '../../../../core/db.js';
import { organizationsWithExpiredClaimFiles } from '../../../../shared/system-lookups.js';
import { recordAudit } from '../../../../shared/audit/index.js';

/**
 * Background retention job for claim evidence files (owner decisions 2026-11-22). Cross-tenant system
 * work, like the subscription expiry job, so it uses withSystem and records an audit row in each
 * organization. Due dates are set by hr-claims/attachments.js (decision: 90 days; repaid: 60 days).
 */
/**
 * Deletes files whose retention ended. Safe on several servers (SKIP LOCKED) and after a crash: the
 * row is marked only after the object is removed, and removing a missing object is not an error.
 */
export async function runAttachmentRetention({
  db,
  storage,
  logger,
  now = new Date(),
  batch = 100,
}) {
  let deleted = 0;
  // Hospital by hospital, each in its own tenant context (plan M4f: no RLS bypass in HRS code).
  for (const organizationId of await organizationsWithExpiredClaimFiles(db, now)) {
    for (;;) {
      const done = await withTenant(db, organizationId, async (trx) => {
        const rows = await trx('claim_attachments')
          .where({ organization_id: organizationId })
          .whereNull('deleted_at')
          .where('delete_after', '<=', now)
          .orderBy('delete_after')
          .limit(batch)
          .forUpdate()
          .skipLocked()
          .select('id', 'organization_id', 'claim_id', 'storage_key');
        for (const r of rows) {
          await storage.remove(r.storage_key);
          await trx('claim_attachments').where({ id: r.id }).update({ deleted_at: trx.fn.now() });
          await recordAudit(trx, {
            organizationId: r.organization_id,
            action: 'claim.attachment_expired',
            entityType: 'employee_claim',
            entityId: r.claim_id,
            metadata: { attachmentId: r.id },
          });
        }
        return rows.length;
      });
      deleted += done;
      if (done < batch) break;
    }
  }
  if (deleted) logger?.info({ job: 'claim_attachment_retention', deleted }, 'claim files deleted');
  return deleted;
}
