/**
 * The proof product's own migration (test suite only, plan M8): its catalog rows and one tenant
 * table with row-level security, written like a real product migration. The proof product test
 * applies it before its tests and reverts it after, with its own migration table.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  const [product] = await knex('products')
    .insert({
      code: 'PROOF_DEMO',
      name: 'Proof product (tests only)',
      description: 'Fictional product of the test suite',
      category: 'test',
      status: 'active',
    })
    .returning('id');
  await knex('roles').insert({ code: 'proof_viewer', product_id: product.id });
  await knex.raw(`
    CREATE TABLE proof_notes (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      body             text NOT NULL CHECK (length(body) BETWEEN 1 AND 200),
      created_at       timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX proof_notes_org_idx ON proof_notes (organization_id);
    ALTER TABLE proof_notes ENABLE ROW LEVEL SECURITY;
    ALTER TABLE proof_notes FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON proof_notes
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  await knex.raw('DROP TABLE proof_notes');
  await knex('user_role_assignments').where({ role_key: 'proof_viewer' }).delete();
  await knex('roles').where({ code: 'proof_viewer' }).delete();
  const product = knex('products').where({ code: 'PROOF_DEMO' }).select('id');
  await knex('organization_subscriptions').whereIn('product_id', product).delete();
  await knex('products').where({ code: 'PROOF_DEMO' }).delete();
}
