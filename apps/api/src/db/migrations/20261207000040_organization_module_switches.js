/**
 * Migration 40: per-hospital switches for modules that need a review before a hospital may use them
 * (owner decision D1, 2026-12-07).
 *
 * `organization_module_switches`: one row per organization and gated module, saying whether the
 * module is on, why, and which Suntek platform admin changed it. **No row means off.** Only the
 * modules named in the CHECK are gated today:
 * - `nursing` (HMS P6, nursing station and vital signs) and
 * - `clinical` (HMS P7, consultation notes and prescriptions),
 * both waiting for a legal/DPDP review (and clinical sign-off for P7). Suntek turns a module on for
 * a hospital only after that review; the API removes the module's permissions while it is off
 * (subscriptions/modules.js), so its routes, menus and dashboards do not exist for the hospital.
 *
 * Tenant table: RLS enabled and forced with the canonical policy. Changed only by platform admins
 * (platform routes, `withSystem`), read inside each organization's tenant context.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE organization_module_switches (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      module_code         text NOT NULL CHECK (module_code IN ('nursing', 'clinical')),
      enabled             boolean NOT NULL,
      reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 500),
      changed_by_admin_id uuid REFERENCES platform_admins (id) ON DELETE SET NULL,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT organization_module_switches_unique UNIQUE (organization_id, module_code)
    );
    CREATE INDEX organization_module_switches_admin_idx
      ON organization_module_switches (changed_by_admin_id);

    ALTER TABLE organization_module_switches ENABLE ROW LEVEL SECURITY;
    ALTER TABLE organization_module_switches FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON organization_module_switches
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS organization_module_switches;');
}
