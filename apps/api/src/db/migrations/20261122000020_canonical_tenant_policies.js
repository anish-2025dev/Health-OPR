/**
 * Migration 20: canonical row-level-security policies for the tables added in migrations 14–16.
 *
 * Those migrations wrote `current_setting('app.current_organization_id', true)::uuid` without
 * NULLIF. Once a pooled connection has served a tenant transaction, that setting is an empty string,
 * so later queries in system mode (app.rls_bypass = 'on') could fail with
 * `invalid input syntax for type uuid: ""`. They also lacked an explicit WITH CHECK.
 * This recreates the policies exactly as the Phase 2 tenancy migration defines them.
 * Forward migration: 14–16 are not edited.
 */

const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";
const OLD_CURRENT_ORG = "current_setting('app.current_organization_id', true)::uuid";
const OLD_BYPASS = "current_setting('app.rls_bypass', true) = 'on'";

const TABLES = [
  'tasks',
  'task_comments',
  'employee_claims',
  'employee_device_registrations',
  'shift_change_requests',
  'profile_update_requests',
];

export async function up(knex) {
  for (const table of TABLES) {
    await knex.raw('DROP POLICY IF EXISTS tenant_isolation ON ??', [table]);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
        WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG})
    `);
  }
}

export async function down(knex) {
  for (const table of TABLES) {
    await knex.raw('DROP POLICY IF EXISTS tenant_isolation ON ??', [table]);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (${OLD_BYPASS} OR organization_id = ${OLD_CURRENT_ORG})
    `);
  }
}
