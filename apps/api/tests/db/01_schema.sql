-- pgTAP schema checks (QA Q4): the AGENTS.md hard rules, checked on the database the migrations
-- build. Run by scripts/qa/db-tests.sh (npm run qa:db-tests) against a freshly migrated database.
-- Each check lists the offending tables or columns, so a failure says exactly what to fix.
BEGIN;
SELECT plan(16);

-- ---------------------------------------------------------------------------------------------
-- Tenant isolation
-- ---------------------------------------------------------------------------------------------
CREATE TEMP VIEW tenant_tables AS
  SELECT c.oid, c.relname::text AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND EXISTS (SELECT 1 FROM pg_attribute a
                WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped);

SELECT is_empty(
  $$ SELECT name FROM tenant_tables
     WHERE NOT (rls AND forced) AND name NOT IN ('patient_account_clinics', 'platform_audit_logs') $$,
  'every tenant-owned table has row-level security enabled AND forced');

-- The only tables with organization_id but no RLS are platform-level by design: a patient
-- account's hospital memberships (ADR 0009) and the operator's audit log (platform_admin migration).
SELECT set_eq(
  $$ SELECT name FROM tenant_tables WHERE NOT (rls AND forced) $$,
  ARRAY['patient_account_clinics', 'platform_audit_logs'],
  'no new table skips RLS without being added to the documented exceptions');

SELECT is_empty(
  $$ SELECT t.name FROM tenant_tables t
     WHERE t.forced AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = t.oid) $$,
  'every table with forced RLS has a policy');

SELECT is_empty(
  $$ SELECT tablename || '.' || policyname FROM pg_policies
     WHERE schemaname = 'public'
       AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%app.current_organization_id%' $$,
  'every RLS policy filters on the caller''s organization (app.current_organization_id)');

SELECT is_empty(
  $$ SELECT c.table_name FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.column_name = 'organization_id' AND c.is_nullable = 'YES'
       AND c.table_name <> 'platform_audit_logs' $$,
  'organization_id is NOT NULL on every tenant table (the platform audit log may name no hospital)');

SELECT is_empty(
  $$ SELECT t.name FROM tenant_tables t
     WHERE NOT EXISTS (
       SELECT 1 FROM pg_constraint k
       WHERE k.conrelid = t.oid AND k.contype = 'f'
         AND (SELECT attnum FROM pg_attribute WHERE attrelid = t.oid AND attname = 'organization_id')
             = ANY (k.conkey)) $$,
  'organization_id is part of a foreign key on every tenant table (directly or with the parent row)');

-- Tables without organization_id hold platform-wide data only. A new one must be added here on
-- purpose, after checking it holds no hospital data.
SELECT set_eq(
  $$ SELECT c.relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND c.relname NOT IN (SELECT name FROM tenant_tables) $$,
  ARRAY['knex_migrations', 'knex_migrations_lock', 'organizations', 'patient_account_otps',
        'patient_account_sessions', 'patient_accounts', 'platform_admins', 'platform_sessions',
        'product_agreements', 'product_modules', 'products', 'roles'],
  'the only tables without organization_id are the known platform-wide ones');

SELECT is(
  (SELECT rolsuper OR rolbypassrls FROM pg_roles
   WHERE oid = (SELECT datdba FROM pg_database WHERE datname = current_database())),
  false,
  'the API role (database owner) is not a superuser and cannot bypass RLS');

-- ---------------------------------------------------------------------------------------------
-- Keys, types and time
-- ---------------------------------------------------------------------------------------------
SELECT is_empty(
  $$ SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p') $$,
  'every table has a primary key');

SELECT is_empty(
  $$ SELECT table_name || ' (' || data_type || ')' FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'id' AND table_name NOT LIKE 'knex_%'
       AND (data_type <> 'uuid' OR coalesce(column_default, '') NOT LIKE 'gen_random_uuid()%') $$,
  'every id column is a uuid defaulting to gen_random_uuid()');

SELECT is_empty(
  $$ SELECT table_name || '.' || column_name || ' (' || data_type || ')'
     FROM information_schema.columns
     WHERE table_schema = 'public' AND data_type IN ('real', 'double precision', 'money') $$,
  'no floating-point or money-type columns (money is numeric)');

SELECT is_empty(
  $$ SELECT table_name || '.' || column_name || ' (' || data_type || ')'
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND column_name ~ '(amount|salary|earnings|deductions|net_pay|wage|fee|price|balance|ctc)'
       AND data_type NOT IN ('numeric', 'date', 'jsonb', 'boolean', 'text') $$,
  'money-looking columns are numeric');

SELECT is_empty(
  $$ SELECT table_name || '.' || column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND data_type = 'timestamp without time zone' $$,
  'every timestamp is timestamptz (stored in UTC)');

SELECT is_empty(
  $$ SELECT table_name || '.' || column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND data_type = 'json' $$,
  'structured data uses jsonb, never json');

-- ---------------------------------------------------------------------------------------------
-- Statutory payroll values are effective-dated records, never constants (AGENTS.md)
-- ---------------------------------------------------------------------------------------------
SELECT columns_are('public', 'statutory_rules',
  ARRAY['id', 'organization_id', 'rule_type', 'jurisdiction', 'effective_from', 'effective_to',
        'configuration_json', 'source_reference', 'approval_status', 'created_by_user_id',
        'approved_by_user_id', 'approved_at', 'created_at'],
  'statutory_rules keeps jurisdiction, effective dates, source reference and approval status');

SELECT col_not_null('public', 'statutory_rules', 'effective_from',
  'a statutory rule always has an effective_from date');

SELECT * FROM finish();
ROLLBACK;
