/**
 * Who owns which code and which table (multi-product plan, test rules 1 and 2; ADR 0012).
 *
 * Owners: `shared` (platform: sign-in, organizations, subscriptions, audit, console), `hrs`
 * (Suntek-HRS, code SUNTEK_MGT) and `opr` (Suntek-OPR, code SUNTEK_OPS).
 *
 * Table ownership is fixed here for the 98 tables that exist on 2026-12-09 (the baseline). A table
 * created by a later migration takes its owner from the product key in the migration's file name
 * (`<timestamp>_<key>_<name>.js`, decision 17), so a product cannot claim a table by editing a list.
 * The shared list is closed: adding a shared table needs the owner's approval.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SRC = path.join(API_ROOT, 'src');
export const MIGRATIONS = path.join(SRC, 'db/migrations');

export const PRODUCTS = ['hrs', 'opr'];

/** Module folders under src/modules, by owner. */
const MODULES = {
  shared: [
    'agreements',
    'analytics',
    'audit',
    'authentication',
    'branches',
    'organizations',
    'platform',
    'staff-access',
    'subscriptions',
  ],
  hrs: [
    'device',
    'hr-attendance',
    'hr-claims',
    'hr-employees',
    'hr-leave',
    'hr-payroll',
    'hr-statutory',
    'messages',
    'org-structure',
    'otp',
    'people-analytics',
    'reminders',
    'retention',
    'tasks',
  ],
  opr: [
    'billing',
    'clinic',
    'clinical',
    'encounters',
    'intelligence',
    'ipd',
    'lab',
    'notifications',
    'nursing',
    'patient-accounts',
    'patients',
    'pharmacy',
    'role-analytics',
    'whatsapp',
  ],
};

/** Router files directly in src/modules. */
const MODULE_FILES = {
  'mgt.routes.js': 'hrs',
  'ops.routes.js': 'opr',
  'platform.routes.js': 'shared',
};

/**
 * The product registry (M2a) is the only code allowed to import every product: `catalog.js` reads
 * each product's data, `registry.js` its functions, `roles.js` its permissions and roles (M2b). Everything else reaches products through them.
 */
export const COMPOSITION_ROOTS = [
  'src/products/catalog.js',
  'src/products/registry.js',
  'src/products/roles.js',
];

export function moduleOwners() {
  const map = new Map();
  for (const [owner, list] of Object.entries(MODULES)) for (const m of list) map.set(m, owner);
  return map;
}

/** Owner of a source file (path relative to the API root, with forward slashes). */
export function ownerOfFile(rel) {
  const parts = rel.split('/');
  if (parts[0] !== 'src') return null;
  // src/products/<key>/… belongs to that product; files directly in src/products are the registry.
  if (parts[1] === 'products')
    return parts.length === 3 ? 'shared' : PRODUCTS.includes(parts[2]) ? parts[2] : null;
  if (parts[1] !== 'modules') return 'shared'; // core, integrations, config, api, db, app.js, server.js
  if (parts.length === 3) return MODULE_FILES[parts[2]] ?? null;
  return moduleOwners().get(parts[2]) ?? null;
}

/** Folders and files that exist under src/modules but have no owner. */
export function unownedModules() {
  const owners = moduleOwners();
  return fs
    .readdirSync(path.join(SRC, 'modules'), { withFileTypes: true })
    .filter((e) => (e.isDirectory() ? !owners.has(e.name) : e.name.endsWith('.js')))
    .filter((e) => e.isDirectory() || !(e.name in MODULE_FILES))
    .map((e) => e.name);
}

// ------------------------------------------------------------------------------------- tables

export const SHARED_TABLES = [
  'organizations',
  'branches',
  'users',
  'user_role_assignments',
  'auth_sessions',
  'user_invites',
  'audit_logs',
  'platform_admins',
  'platform_sessions',
  'platform_audit_logs',
  'products',
  'product_modules',
  'organization_subscriptions',
  'subscription_history',
  'subscription_notifications',
  'organization_module_switches',
  'product_agreements',
  // The roles catalog (plan M3a, migration 41; ADR 0012: the 19th shared table).
  'roles',
  'agreement_acceptances',
];

const BASELINE = {
  hrs: [
    'attendance_days',
    'attendance_policies',
    'attendance_punches',
    'attendance_regularizations',
    'claim_attachments',
    'claim_repayments',
    'departments',
    'designations',
    'employee_claims',
    'employee_device_registrations',
    'employee_message_recipients',
    'employee_messages',
    'employee_statutory',
    'employees',
    'holidays',
    'leave_balance_adjustments',
    'leave_requests',
    'leave_types',
    'otp_challenges',
    'pay_policies',
    'payroll_adjustments',
    'payroll_items',
    'payroll_runs',
    'payroll_settings',
    'profile_update_requests',
    'salary_components',
    'salary_structure_lines',
    'salary_structures',
    'shift_change_requests',
    'shifts',
    'statutory_rules',
    'task_comments',
    'task_reminders',
    'tasks',
  ],
  opr: [
    'appointments',
    'beds',
    'bill_line_items',
    'bill_number_counters',
    'bill_payments',
    'clinical_note_addenda',
    'clinical_notes',
    'consents',
    'contact_patient_links',
    'contacts',
    'data_principal_requests',
    'diagnostic_orders',
    'diagnostic_result_values',
    'diagnostic_results',
    'diagnostic_test_parameters',
    'diagnostic_tests',
    'doctor_schedules',
    'doctor_time_off',
    'doctors',
    'encounters',
    'inventory_batches',
    'inventory_items',
    'inventory_movements',
    'ipd_admissions',
    'notification_log',
    'nursing_observations',
    // Patient identity: OPR data, across hospitals inside OPR (owner decision 2026-12-09, plan
    // decision 21): it must be separable together with the clinical records.
    'patient_account_clinics',
    'patient_account_otps',
    'patient_account_sessions',
    'patient_accounts',
    'patient_bills',
    'patient_duplicate_flags',
    'patient_settings',
    'patients',
    'pharmacy_dispenses',
    'prescription_items',
    'prescriptions',
    'privacy_notice_versions',
    'queue_counters',
    'queue_entries',
    'tax_rules',
    'vital_alert_ranges',
    'whatsapp_channels',
    'whatsapp_conversations',
    'whatsapp_inbound_events',
    'wards',
  ],
};

/** The last migration of the baseline; later migrations name their product in the file name. */
export const BASELINE_LAST_MIGRATION = '20261207000040_organization_module_switches.js';

const CREATE_RE =
  /CREATE TABLE (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)|createTable\(\s*'([a-z0-9_]+)'/g;

/** Every table created by a migration: [{ table, file }]. */
export function migrationTables() {
  const out = [];
  for (const file of fs.readdirSync(MIGRATIONS).sort()) {
    if (!file.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
    for (const m of src.matchAll(CREATE_RE)) out.push({ table: m[1] || m[2], file });
  }
  return out;
}

/** Owner of a table created in `file`, or null if it can't be decided. */
export function tableOwnerFor(table, file) {
  if (SHARED_TABLES.includes(table)) return 'shared';
  if (file <= BASELINE_LAST_MIGRATION) {
    for (const p of PRODUCTS) if (BASELINE[p].includes(table)) return p;
    return null;
  }
  const key = file.split('_')[1];
  return PRODUCTS.includes(key) ? key : null;
}

/** Map table → owner for every table in the migrations. */
export function tableOwners() {
  const map = new Map();
  for (const { table, file } of migrationTables()) map.set(table, tableOwnerFor(table, file));
  return map;
}

// --------------------------------------------------------------------------------- source scan

export function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name))
        : e.name.endsWith('.js')
          ? [path.join(dir, e.name)]
          : [],
    );
}

export const rel = (abs) => path.relative(API_ROOT, abs).split(path.sep).join('/');

/** Strips // and /* *\/ comments so commented-out code and prose don't count. */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const IMPORT_RES = [
  /\bimport\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g, // import x from '…', import '…'
  /\bexport\s+(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s+)?from\s+['"]([^'"]+)['"]/g, // re-exports
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, // dynamic import()
];

/** Relative imports of a file, resolved to API-root-relative paths. */
export function importsOf(abs) {
  const src = stripComments(fs.readFileSync(abs, 'utf8'));
  const out = new Set();
  for (const re of IMPORT_RES)
    for (const m of src.matchAll(re)) {
      if (!m[1].startsWith('.')) continue;
      out.add(rel(path.resolve(path.dirname(abs), m[1])));
    }
  return [...out];
}

/** Dynamic import() with a computed path: can't be checked, so it is forbidden. */
export function computedImports(abs) {
  const src = stripComments(fs.readFileSync(abs, 'utf8'));
  return [...src.matchAll(/\bimport\(\s*([^'")\s][^)]*)\)/g)].map((m) => m[1].trim());
}

/**
 * Table names a file uses: any string literal that is exactly a table name (query builder calls and
 * the lists that feed `trx(table)`), and names after SQL keywords inside raw SQL.
 */
export function tablesUsedBy(abs, owners) {
  const src = stripComments(fs.readFileSync(abs, 'utf8'));
  const found = new Set();
  for (const m of src.matchAll(/['"`]([a-z_][a-z0-9_]*)(?:\s+as\s+[a-z_]+)?['"`]/g))
    if (owners.has(m[1])) found.add(m[1]);
  for (const m of src.matchAll(
    /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|REFERENCES|from|join|into|update)\s+([a-z_][a-z0-9_]*)\b/g,
  ))
    if (owners.has(m[1])) found.add(m[1]);
  return [...found];
}

/** Query-builder calls whose table is a variable, such as `trx(table)`. */
export function variableTableCalls(abs) {
  const src = stripComments(fs.readFileSync(abs, 'utf8'));
  return [...src.matchAll(/\b(?:trx|knex|db|tx)\(\s*([a-z_][A-Za-z0-9_.]*)\s*\)/g)]
    .map((m) => m[1])
    .filter((v) => !['db', 'trx', 'knex', 'tx'].includes(v));
}

export const usesWithSystem = (abs) =>
  /\bwithSystem\b/.test(stripComments(fs.readFileSync(abs, 'utf8')));
