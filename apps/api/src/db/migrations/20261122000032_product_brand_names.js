/**
 * Migration 32: product brand names (owner decision 2026-11-22).
 *   SUNTEK_MGT  Suntek-Mgt → Suntek-HRS  (HR system)
 *   SUNTEK_OPS  Suntek-ops → Suntek-OPR  (hospital operations)
 * Only display names change; product codes stay, so subscriptions and agreements are unaffected.
 * Unpublished agreement DRAFTS get the new names too. Published or retired agreements are never
 * edited (organizations accepted that exact text; a database trigger enforces it), so a new name in
 * them needs a new agreement version published by Suntek.
 */
const RENAMES = [
  ['SUNTEK_MGT', 'Suntek-Mgt', 'Suntek-HRS'],
  ['SUNTEK_OPS', 'Suntek-ops', 'Suntek-OPR'],
];

/** direction 'forward' applies the new names; 'back' restores the old ones. */
async function rename(knex, direction) {
  for (const [code, oldName, newName] of RENAMES) {
    const [a, b] = direction === 'forward' ? [oldName, newName] : [newName, oldName];
    await knex('products').where({ code, name: a }).update({ name: b });
    await knex.raw(
      `UPDATE product_agreements
          SET title = replace(title, ?, ?), body = replace(body, ?, ?)
        WHERE status = 'draft'
          AND product_id = (SELECT id FROM products WHERE code = ?)`,
      [a, b, a, b, code],
    );
  }
}

export async function up(knex) {
  await rename(knex, 'forward');
}

export async function down(knex) {
  await rename(knex, 'back');
}
