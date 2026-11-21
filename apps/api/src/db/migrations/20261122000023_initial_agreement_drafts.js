/**
 * Migration 23: a simple first agreement per product, as an editable DRAFT (owner decision
 * 2026-11-22: "initially a simple agreement and we can change it").
 *
 * The text only describes how the product works; it is not legal advice and is NOT published. A Suntek
 * platform admin reviews it, edits it in the console and publishes it. Until a version is published
 * nothing has to be accepted. Skipped for a product that already has any agreement.
 */

const NOTE = 'DRAFT FOR SUNTEK REVIEW. Edit before publishing; have it checked by your adviser.';

const COMMON = (product, scope, data) => `${NOTE}

${product} agreement

1. Service. Suntek provides ${product}, online software for ${scope}, to the organization that subscribes to it.

2. Access. The organization owner decides who in the organization gets access and keeps sign-in details safe.

3. Data. The organization owns the ${data} it enters. Suntek stores and processes it only to provide the service, keeps it separate from other organizations' data and does not sell it.

4. Checking results. Results depend on the rules and information the organization enters. The organization checks them before relying on them.

5. Subscription. Using the product needs an active subscription. If it ends or is suspended, the data stays stored and can be viewed, but not changed, until access is restored.

6. Changes. Suntek may publish a new version of this agreement. An owner must accept it before the product can be used to make changes again.

7. Contact. For questions about this agreement, contact Suntek.
`;

const DRAFTS = {
  SUNTEK_MGT: {
    title: 'Suntek-Mgt agreement',
    body: COMMON(
      'Suntek-Mgt',
      'managing employees, attendance, leave, shifts, tasks, requests and payroll',
      'employee and business information',
    ),
  },
  SUNTEK_OPS: {
    title: 'Suntek-ops agreement',
    body: COMMON(
      'Suntek-ops',
      'running a clinic or hospital front office: patients, appointments, queues and patient messages',
      'patient and clinic information (the organization remains responsible for the patient consents and notices it collects)',
    ),
  },
};

export async function up(knex) {
  for (const [code, draft] of Object.entries(DRAFTS)) {
    const product = await knex('products').where({ code }).first('id');
    if (!product) continue;
    const existing = await knex('product_agreements').where({ product_id: product.id }).first('id');
    if (existing) continue;
    await knex('product_agreements').insert({
      product_id: product.id,
      version: 1,
      title: draft.title,
      body: draft.body,
      status: 'draft',
    });
  }
}

export async function down(knex) {
  // Removes only the untouched seeded drafts; published or edited agreements are kept.
  for (const [code, draft] of Object.entries(DRAFTS)) {
    const product = await knex('products').where({ code }).first('id');
    if (!product) continue;
    await knex('product_agreements')
      .where({ product_id: product.id, status: 'draft', version: 1, body: draft.body })
      .delete();
  }
}
