/**
 * Migration 21: product catalog and organization subscriptions (Suntek Part 2 §6–7).
 *
 * - products / product_modules: platform catalog (not tenant data, no RLS). Seeded with
 *   SUNTEK_MGT (HRMS), SUNTEK_OPS (hospital) and SUNTEK_TRANSPORT (planned placeholder only).
 * - organization_subscriptions: one row per organization and product, changed only by Suntek
 *   platform admins. Stored statuses: none, trial, active, grace_period, suspended, cancelled.
 *   "expired" is computed from expires_at at request time, so access ends at the exact moment.
 * - subscription_history: append-only record of every change (who, from, to, dates, reason).
 *
 * Owner decision 2026-11-22: no backfill. Existing (demo) organizations get no rows; organizations
 * register again on the real product and a platform admin assigns products.
 */

const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";
const STATUSES = "'none', 'trial', 'active', 'grace_period', 'suspended', 'cancelled'";

const PRODUCTS = [
  {
    code: 'SUNTEK_MGT',
    name: 'Suntek-Mgt',
    description: 'HRMS: employees, attendance, leave, shifts, tasks, requests, payroll',
    category: 'hrms',
    status: 'active',
    modules: [
      ['employees', 'Employees and company structure'],
      ['attendance', 'Attendance'],
      ['leave', 'Leave'],
      ['tasks', 'Tasks'],
      ['requests', 'Shift, profile and financial requests'],
      ['payroll', 'Payroll and payslips'],
      ['messages', 'Messages to employees'],
      ['analytics', 'Workforce and owner analytics'],
    ],
  },
  {
    code: 'SUNTEK_OPS',
    name: 'Suntek-ops',
    description: 'Hospital: patients, consent, doctors, appointments, queue, WhatsApp',
    category: 'hospital',
    status: 'active',
    modules: [
      ['patients', 'Patients, family and consent'],
      ['doctors', 'Doctors and schedules'],
      ['appointments', 'Appointments and walk-ins'],
      ['queue', 'Queue and tokens'],
      ['messaging', 'WhatsApp and SMS'],
      ['patient_site', 'Patient website'],
      ['analytics', 'Clinic analytics'],
    ],
  },
  {
    code: 'SUNTEK_TRANSPORT',
    name: 'Suntek-transport',
    description: 'Future product (not built)',
    category: 'transport',
    status: 'planned',
    modules: [],
  },
];

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE products (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code         text NOT NULL UNIQUE CHECK (code ~ '^[A-Z][A-Z0-9_]{2,40}$'),
      name         text NOT NULL,
      description  text,
      category     text NOT NULL,
      status       text NOT NULL CHECK (status IN ('active', 'inactive', 'planned')),
      version      text NOT NULL DEFAULT '1',
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE product_modules (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id  uuid NOT NULL REFERENCES products (id),
      code        text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,40}$'),
      name        text NOT NULL,
      status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'planned')),
      UNIQUE (product_id, code)
    );

    CREATE TABLE organization_subscriptions (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      product_id         uuid NOT NULL REFERENCES products (id),
      status             text NOT NULL CHECK (status IN (${STATUSES})),
      starts_at          timestamptz,
      expires_at         timestamptz,
      grace_until        timestamptz,
      reason             text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
      updated_by_admin_id uuid REFERENCES platform_admins (id),
      version            integer NOT NULL DEFAULT 1,
      created_at         timestamptz NOT NULL DEFAULT now(),
      updated_at         timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, product_id),
      UNIQUE (organization_id, id),
      CHECK (expires_at IS NULL OR starts_at IS NULL OR expires_at > starts_at),
      CHECK (status <> 'trial' OR expires_at IS NOT NULL),
      CHECK (status <> 'grace_period' OR grace_until IS NOT NULL)
    );

    CREATE TABLE subscription_history (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    uuid NOT NULL,
      subscription_id    uuid NOT NULL,
      product_id         uuid NOT NULL REFERENCES products (id),
      from_status        text,
      to_status          text NOT NULL,
      starts_at          timestamptz,
      expires_at         timestamptz,
      grace_until        timestamptz,
      reason             text NOT NULL,
      admin_id           uuid REFERENCES platform_admins (id),
      created_at         timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (organization_id, subscription_id)
        REFERENCES organization_subscriptions (organization_id, id)
    );
    CREATE INDEX subscription_history_org_idx
      ON subscription_history (organization_id, subscription_id, created_at DESC);

    CREATE FUNCTION subscription_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'subscription_history is append-only';
    END $$;
    CREATE TRIGGER subscription_history_no_change
      BEFORE UPDATE OR DELETE ON subscription_history
      FOR EACH ROW EXECUTE FUNCTION subscription_history_append_only();
  `);

  for (const table of ['organization_subscriptions', 'subscription_history']) {
    await knex.raw(`
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${table}
        USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
        WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
    `);
  }

  for (const p of PRODUCTS) {
    const [row] = await knex('products')
      .insert({
        code: p.code,
        name: p.name,
        description: p.description,
        category: p.category,
        status: p.status,
      })
      .returning('id');
    if (p.modules.length) {
      await knex('product_modules').insert(
        p.modules.map(([code, name]) => ({ product_id: row.id, code, name })),
      );
    }
  }
}

export async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS subscription_history;
    DROP FUNCTION IF EXISTS subscription_history_append_only();
    DROP TABLE IF EXISTS organization_subscriptions;
    DROP TABLE IF EXISTS product_modules;
    DROP TABLE IF EXISTS products;
  `);
}
