import { createHash } from 'node:crypto';
import { AppError, conflict, notFound } from '../../core/errors.js';

const iso = (v) => (v ? new Date(v).toISOString() : null);
export const bodyHash = (body) => createHash('sha256').update(body, 'utf8').digest('hex');

export function presentAgreement(a, { includeBody = false } = {}) {
  return {
    id: a.id,
    productCode: a.product_code,
    version: a.version,
    title: a.title,
    ...(includeBody ? { body: a.body } : {}),
    status: a.status,
    publishedAt: iso(a.published_at),
    retiredAt: iso(a.retired_at),
    createdAt: iso(a.created_at),
    updatedAt: iso(a.updated_at),
  };
}

const agreementQuery = (trx) =>
  trx('product_agreements as a')
    .join('products as p', 'p.id', 'a.product_id')
    .select('a.*', 'p.code as product_code');

async function productByCode(trx, code, { lock = false } = {}) {
  const q = trx('products').where({ code });
  const product = await (lock ? q.forUpdate().first() : q.first());
  if (!product) throw notFound('Product not found');
  return product;
}

export async function listAgreementVersions(trx, productCode) {
  const product = await productByCode(trx, productCode);
  const rows = await agreementQuery(trx)
    .where('a.product_id', product.id)
    .orderBy('a.version', 'desc');
  return rows.map((a) => presentAgreement(a, { includeBody: true }));
}

export async function getAgreement(trx, id) {
  const row = await agreementQuery(trx).where('a.id', id).first();
  if (!row) throw notFound('Agreement not found');
  return row;
}

/** New draft with the next version number (the product row is locked so numbers never collide). */
export async function createDraft(trx, { productCode, title, body, adminId }) {
  const product = await productByCode(trx, productCode, { lock: true });
  if (product.status !== 'active') {
    throw new AppError(409, 'PRODUCT_NOT_AVAILABLE', `${product.name} is not available yet`);
  }
  const { max } = await trx('product_agreements')
    .where({ product_id: product.id })
    .max({ max: 'version' })
    .first();
  const [row] = await trx('product_agreements')
    .insert({
      product_id: product.id,
      version: (max ?? 0) + 1,
      title,
      body,
      created_by_admin_id: adminId,
    })
    .returning('id');
  return getAgreement(trx, row.id);
}

export async function updateDraft(trx, id, { title, body }) {
  const current = await getAgreement(trx, id);
  if (current.status !== 'draft') {
    throw conflict(
      'AGREEMENT_PUBLISHED',
      'Published agreements cannot be edited; create a new version',
    );
  }
  await trx('product_agreements')
    .where({ id })
    .update({
      ...(title !== undefined ? { title } : {}),
      ...(body !== undefined ? { body } : {}),
      updated_at: trx.fn.now(),
    });
  return getAgreement(trx, id);
}

/** Publishes a draft; the product's previously published version is retired in the same step. */
export async function publishAgreement(trx, id, adminId) {
  const draft = await getAgreement(trx, id);
  await productByCode(trx, draft.product_code, { lock: true });
  const locked = await trx('product_agreements').where({ id }).forUpdate().first();
  if (locked.status !== 'draft') {
    throw conflict('AGREEMENT_NOT_DRAFT', 'Only a draft can be published');
  }
  const previous = await trx('product_agreements')
    .where({ product_id: locked.product_id, status: 'published' })
    .first('id', 'version');
  if (previous) {
    await trx('product_agreements')
      .where({ id: previous.id })
      .update({ status: 'retired', retired_at: trx.fn.now(), updated_at: trx.fn.now() });
  }
  await trx('product_agreements').where({ id }).update({
    status: 'published',
    published_at: trx.fn.now(),
    published_by_admin_id: adminId,
    updated_at: trx.fn.now(),
  });
  return { agreement: await getAgreement(trx, id), retiredVersion: previous?.version ?? null };
}

export async function deleteDraft(trx, id) {
  const current = await getAgreement(trx, id);
  if (current.status !== 'draft') {
    throw conflict('AGREEMENT_PUBLISHED', 'Published agreements cannot be deleted');
  }
  await trx('product_agreements').where({ id }).delete();
}

/**
 * For each active product: the currently published agreement and whether this organization has
 * accepted that exact version. `status` is `accepted`, `pending` (a published version not yet
 * accepted, including a new version after an older acceptance) or `not_published`.
 */
export async function organizationAgreements(trx, organizationId, { includeBody = false } = {}) {
  const products = await trx('products').where({ status: 'active' }).orderBy('code');
  const published = await agreementQuery(trx).where('a.status', 'published');
  const byProduct = new Map(published.map((a) => [a.product_id, a]));
  const acceptances = await trx('agreement_acceptances as x')
    .leftJoin('users as u', function joinUser() {
      this.on('u.id', 'x.accepted_by_user_id').andOn('u.organization_id', 'x.organization_id');
    })
    .where('x.organization_id', organizationId)
    .orderBy('x.accepted_at', 'desc')
    .select('x.*', 'u.full_name as accepted_by_name');

  return products.map((p) => {
    const current = byProduct.get(p.id);
    const forProduct = acceptances.filter((x) => x.product_id === p.id);
    const acceptedCurrent = current && forProduct.find((x) => x.agreement_id === current.id);
    const last = forProduct[0];
    return {
      product: { code: p.code, name: p.name },
      status: !current ? 'not_published' : acceptedCurrent ? 'accepted' : 'pending',
      agreement: current ? presentAgreement(current, { includeBody }) : null,
      acceptance: acceptedCurrent
        ? {
            version: acceptedCurrent.agreement_version,
            acceptedAt: iso(acceptedCurrent.accepted_at),
            acceptedBy: acceptedCurrent.accepted_by_name,
          }
        : null,
      lastAcceptedVersion: last?.agreement_version ?? null,
    };
  });
}

/**
 * Records an owner's acceptance of the currently published version. `version` must match what the
 * owner was shown, so a version published in between is never accepted unseen. Idempotent.
 */
export async function acceptAgreement(trx, { organizationId, agreementId, version, userId, meta }) {
  const agreement = await getAgreement(trx, agreementId);
  if (agreement.status !== 'published') {
    throw conflict(
      'AGREEMENT_NOT_CURRENT',
      'This agreement version is no longer current. Reload it.',
    );
  }
  if (agreement.version !== version) {
    throw conflict(
      'AGREEMENT_VERSION_CHANGED',
      'A newer version was published. Read it before accepting.',
    );
  }
  const existing = await trx('agreement_acceptances')
    .where({ organization_id: organizationId, agreement_id: agreementId })
    .first();
  if (existing) return { acceptance: existing, created: false };
  const [row] = await trx('agreement_acceptances')
    .insert({
      organization_id: organizationId,
      product_id: agreement.product_id,
      agreement_id: agreement.id,
      agreement_version: agreement.version,
      body_sha256: bodyHash(agreement.body),
      accepted_by_user_id: userId,
      ip: meta.ip ?? null,
      user_agent: meta.userAgent?.slice(0, 300) ?? null,
    })
    .onConflict(['organization_id', 'agreement_id'])
    .ignore()
    .returning('*');
  if (!row) {
    return {
      acceptance: await trx('agreement_acceptances')
        .where({ organization_id: organizationId, agreement_id: agreementId })
        .first(),
      created: false,
    };
  }
  return { acceptance: row, created: true, agreement };
}
