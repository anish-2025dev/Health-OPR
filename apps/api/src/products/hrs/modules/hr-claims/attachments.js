import { createHash, randomUUID } from 'node:crypto';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { StorageNotConfiguredError } from '../../../../integrations/storage/index.js';
import { recordAudit } from '../../../../shared/audit/index.js';

/**
 * Claim evidence files (owner decisions 2026-11-22): images and PDFs only, at most 3 per request,
 * images up to 1 MB (the browser compresses photos first) and PDFs up to 5 MB. The type is taken
 * from the file's first bytes, never from its name or the request header. Files live in object
 * storage; the database keeps metadata only.
 */
export const MAX_FILES = 3;
export const MAX_IMAGE_BYTES = 1024 * 1024;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const DECIDED_RETENTION_DAYS = 90; // insurance/other, and rejected requests
export const REPAID_RETENTION_DAYS = 60; // loans/advances after full repayment
const DAY = 86_400_000;

/** Content type from magic bytes, or null. */
export function detectType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** A safe display name: letters, digits, dot, dash, underscore and space; extension from the type. */
export function safeFileName(raw, type) {
  const base = String(raw ?? '')
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[^\w .-]/g, '')
    .replace(/^[.\s-]+/, '')
    .trim()
    .slice(0, 80);
  return `${base || 'document'}.${EXT[type]}`;
}

export const presentAttachment = (a) => ({
  id: a.id,
  fileName: a.file_name,
  contentType: a.content_type,
  sizeBytes: a.size_bytes,
  uploadedAt: a.created_at,
  deleteAfter: a.delete_after,
  deleted: Boolean(a.deleted_at),
});

/** Attachments for several claims at once: { claimId: [attachment, ...] }. */
export async function attachmentsFor(trx, orgId, claimIds) {
  if (!claimIds.length) return {};
  const rows = await trx('claim_attachments')
    .where({ organization_id: orgId })
    .whereIn('claim_id', claimIds)
    .orderBy('created_at')
    .select('*');
  const out = {};
  for (const r of rows) (out[r.claim_id] ??= []).push(presentAttachment(r));
  return out;
}

const storageError = (err) =>
  err instanceof StorageNotConfiguredError
    ? new AppError(
        503,
        'UPLOADS_NOT_AVAILABLE',
        'File uploads are not set up yet. Use a link instead.',
      )
    : new AppError(502, 'STORAGE_FAILED', 'The file could not be stored. Please try again.');

/** The employee adds a file to their own pending request. */
export async function addAttachment(
  trx,
  { storage, orgId, claim, auth, body, fileName, ip, requestId },
) {
  if (claim.status !== 'pending') {
    throw conflict('CLAIM_ALREADY_DECIDED', 'Files can be added only while the request is pending');
  }
  const type = detectType(body);
  if (!type) {
    throw new AppError(
      415,
      'UNSUPPORTED_FILE',
      'Only photos (JPEG, PNG, WebP) and PDF files are allowed',
    );
  }
  const max = type === 'application/pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  if (body.length > max) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      type === 'application/pdf' ? 'PDF files can be up to 5 MB' : 'Photos can be up to 1 MB',
    );
  }
  // Lock the request so two parallel uploads cannot exceed the limit.
  await trx('employee_claims')
    .where({ organization_id: orgId, id: claim.id })
    .forUpdate()
    .first('id');
  const { n } = await trx('claim_attachments')
    .where({ organization_id: orgId, claim_id: claim.id })
    .whereNull('deleted_at')
    .count({ n: '*' })
    .first();
  if (Number(n) >= MAX_FILES) {
    throw new AppError(409, 'TOO_MANY_FILES', `At most ${MAX_FILES} files per request`);
  }
  const id = randomUUID();
  const key = `${orgId}/claims/${claim.id}/${id}`;
  try {
    await storage.put(key, body, type);
  } catch (err) {
    throw storageError(err);
  }
  const [row] = await trx('claim_attachments')
    .insert({
      id,
      organization_id: orgId,
      claim_id: claim.id,
      employee_id: claim.employee_id,
      storage_key: key,
      content_type: type,
      size_bytes: body.length,
      sha256: createHash('sha256').update(body).digest('hex'),
      file_name: safeFileName(fileName, type),
      uploaded_by_user_id: auth.userId ?? null,
    })
    .returning('*');
  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId: auth.userId ?? null,
    action: 'claim.attachment_added',
    entityType: 'employee_claim',
    entityId: claim.id,
    ip,
    requestId,
    metadata: { attachmentId: id, contentType: type, sizeBytes: body.length },
  });
  return presentAttachment(row);
}

/** Loads one attachment of a claim (404 when it doesn't exist or was deleted). */
export async function getAttachment(trx, orgId, claimId, attachmentId) {
  const a = await trx('claim_attachments')
    .where({ organization_id: orgId, claim_id: claimId, id: attachmentId })
    .first();
  if (!a || a.deleted_at) throw notFound('File not found');
  return a;
}

/** The employee removes a file from their own pending request. */
export async function removeAttachment(
  trx,
  { storage, orgId, claim, attachmentId, auth, ip, requestId },
) {
  if (claim.status !== 'pending') {
    throw conflict(
      'CLAIM_ALREADY_DECIDED',
      'Files can be removed only while the request is pending',
    );
  }
  const a = await getAttachment(trx, orgId, claim.id, attachmentId);
  await trx('claim_attachments').where({ id: a.id }).update({ deleted_at: trx.fn.now() });
  try {
    await storage.remove(a.storage_key);
  } catch (err) {
    throw storageError(err);
  }
  await recordAudit(trx, {
    organizationId: orgId,
    actorUserId: auth.userId ?? null,
    action: 'claim.attachment_removed',
    entityType: 'employee_claim',
    entityId: claim.id,
    ip,
    requestId,
    metadata: { attachmentId: a.id },
  });
}

/** Streams a file to an authorized viewer (the route checks who may see the request). */
export async function sendAttachment(res, { storage, attachment }) {
  let file;
  try {
    file = await storage.get(attachment.storage_key);
  } catch (err) {
    throw storageError(err);
  }
  res.set({
    'Content-Type': attachment.content_type,
    'Content-Length': String(file.body.length),
    // Always a download: a PDF never runs inside this site's origin.
    'Content-Disposition': `attachment; filename="${attachment.file_name}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(file.body);
}

/** Retention: called when a request is decided. Insurance/other and rejected: 90 days. */
export async function scheduleOnDecision(trx, orgId, claim, status) {
  const isLoan = ['loan', 'salary_advance'].includes(claim.claim_type);
  if (isLoan && status === 'approved') return; // kept until repaid
  await trx('claim_attachments')
    .where({ organization_id: orgId, claim_id: claim.id })
    .whereNull('deleted_at')
    .update({ delete_after: new Date(Date.now() + DECIDED_RETENTION_DAYS * DAY) });
}

/** Retention: called when a loan/advance is fully repaid. 60 days for disputes. */
export async function scheduleOnRepaid(trx, orgId, claimId) {
  await trx('claim_attachments')
    .where({ organization_id: orgId, claim_id: claimId })
    .whereNull('deleted_at')
    .update({ delete_after: new Date(Date.now() + REPAID_RETENTION_DAYS * DAY) });
}
