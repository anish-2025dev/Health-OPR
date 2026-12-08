import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { listRoutes, recordMountPaths } from './route-inventory.js';

/**
 * Snapshots for the multi-product moves (plan M1a: K1 routes, OpenAPI ratchet, database objects).
 *
 * - Routes: every method and URL with its class (staff, patient, webhook, platform, probe), the
 *   product that answers it (by its /mgt or /ops alias) and its named permission guards. A move must
 *   not drop, rename or re-guard a route; the WhatsApp webhook URL is registered with Meta (K1).
 * - OpenAPI ratchet: routes missing from docs/openapi/healthos.yaml may only become fewer
 *   (contract.test.js checks the other direction: every documented path exists).
 * - Database objects: tables (with RLS state), foreign keys, functions, triggers, RLS policies, views
 *   and sequences, read from PostgreSQL itself. (PostgreSQL does not record which tables a PL/pgSQL
 *   body reads, so function-to-table use is listed by the plan, not here.) It is the starting list for any later
 *   schema split (plan section 14b, step 3), and a move must not change it.
 *
 * A snapshot proves "unchanged", not "correct". When a change is intended, regenerate with
 * `npx vitest run --config vitest.integration.config.js tests/integration/product-snapshots.test.js -u`
 * and review the diff in the pull request. The OpenAPI list is rewritten with UPDATE_RATCHET=1.
 */
recordMountPaths();
const { setupTestApp } = await import('./helpers.js');
const { app, db } = setupTestApp();
afterAll(() => db.destroy());

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = '/api/v1';
const APP_MIDDLEWARE = new Set([
  'requestId',
  'result',
  'helmetMiddleware',
  'corsMiddleware',
  'jsonParser',
  'cookieParser',
  'anonymous',
  '',
]);

const routes = listRoutes(app);
const keys = new Set(routes.map((r) => `${r.method} ${r.path}`));

/** Strips the /mgt or /ops alias: the path as clients call it at the root. */
const rootPath = (p) => p.replace(/^\/api\/v1\/(mgt|ops)(?=\/|$)/, BASE);

function classOf(p) {
  const rest = rootPath(p).slice(BASE.length);
  if (!p.startsWith(BASE) || /^\/health(\/|$)/.test(rest)) return 'probe';
  if (rest.startsWith('/webhooks/')) return 'webhook';
  if (/^\/(patient-auth|patient|public)(\/|$)/.test(rest)) return 'patient';
  if (rest.startsWith('/platform')) return 'platform';
  return 'staff';
}

function productOf(method, p) {
  if (p.startsWith(`${BASE}/mgt`)) return 'hrs';
  if (p.startsWith(`${BASE}/ops`)) return 'opr';
  if (!p.startsWith(BASE)) return 'shared';
  const rest = p.slice(BASE.length);
  const owners = [
    keys.has(`${method} ${BASE}/mgt${rest}`) && 'hrs',
    keys.has(`${method} ${BASE}/ops${rest}`) && 'opr',
  ].filter(Boolean);
  return owners.length ? owners.join('+') : 'shared';
}

describe('route snapshot (K1)', () => {
  it('every method and URL keeps its class, product and guards', async () => {
    const lines = routes
      .map((r) => {
        const guards = r.guards.filter((g) => !APP_MIDDLEWARE.has(g));
        const anyOf = r.anyOf ? ` anyOf=${[...r.anyOf].join('|')}` : '';
        return `${r.method} ${r.path} class=${classOf(r.path)} product=${productOf(r.method, r.path)} guards=${guards.join(',') || '-'}${anyOf}`;
      })
      .sort();
    expect(lines.length).toBeGreaterThan(600);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('snapshots/routes.txt');
  });

  it('the WhatsApp webhook keeps its registered URL', () => {
    expect(keys.has(`GET ${BASE}/webhooks/whatsapp`)).toBe(true);
    expect(keys.has(`POST ${BASE}/webhooks/whatsapp`)).toBe(true);
  });
});

describe('OpenAPI ratchet', () => {
  const spec = parse(
    fs.readFileSync(path.resolve(here, '../../../../docs/openapi/healthos.yaml'), 'utf8'),
  );
  const documented = new Set(
    Object.entries(spec.paths).flatMap(([template, item]) =>
      Object.keys(item)
        .filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))
        .map((m) => `${m.toUpperCase()} ${BASE}${template.replace(/\{([^}]+)\}/g, ':$1')}`),
    ),
  );
  // Aliases (/mgt, /ops) are documented once, at the root.
  const undocumented = [
    ...new Set(
      routes
        .filter((r) => r.path.startsWith(BASE))
        .map((r) => `${r.method} ${rootPath(r.path)}`)
        .filter((k) => !documented.has(k)),
    ),
  ].sort();

  const file = path.join(here, 'snapshots/openapi-undocumented.txt');
  const recorded = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
    : [];

  it('no new route is missing from the OpenAPI file', () => {
    if (process.env.UPDATE_RATCHET) {
      fs.writeFileSync(file, `${undocumented.join('\n')}\n`);
      return;
    }
    expect(undocumented.filter((k) => !recorded.includes(k))).toEqual([]);
  });

  it('routes documented since are removed from the list (it only shrinks)', () => {
    if (process.env.UPDATE_RATCHET) return;
    expect(recorded.filter((k) => !undocumented.includes(k))).toEqual([]);
  });
});

describe('database objects', () => {
  it('tables, keys, functions, triggers, policies, views and sequences are unchanged', async () => {
    const q = async (sql) => (await db.raw(sql)).rows.map((r) => Object.values(r).join(' '));
    const sections = {
      tables: await q(`
        SELECT 'table ' || c.relname || ' rls=' || c.relrowsecurity || ' forced=' || c.relforcerowsecurity
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname NOT LIKE 'knex_%'
        ORDER BY 1`),
      'foreign keys': await q(`
        SELECT 'fk ' || conrelid::regclass || ' -> ' || confrelid::regclass || ' ' || conname
               || ' on_delete=' || confdeltype::text
        FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
        ORDER BY 1`),
      functions: await q(`
        SELECT 'function ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
               || ' security_definer=' || p.prosecdef
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        ORDER BY 1`),
      triggers: await q(`
        SELECT 'trigger ' || t.tgrelid::regclass || ' ' || t.tgname || ' -> ' || p.proname
        FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE NOT t.tgisinternal AND t.tgrelid::regclass::text NOT LIKE 'knex_%'
        ORDER BY 1`),
      policies: await q(`
        SELECT 'policy ' || tablename || ' ' || policyname || ' ' || cmd
        FROM pg_policies WHERE schemaname = 'public'
        ORDER BY 1`),
      views: await q(`
        SELECT 'view ' || viewname FROM pg_views WHERE schemaname = 'public' ORDER BY 1`),
      sequences: await q(`
        SELECT 'sequence ' || sequencename FROM pg_sequences
        WHERE schemaname = 'public' AND sequencename NOT LIKE 'knex_%'
        ORDER BY 1`),
    };
    const text = Object.entries(sections)
      .map(([name, rows]) => [`# ${name} (${rows.length})`, ...rows].join('\n'))
      .join('\n\n');
    await expect(`${text}\n`).toMatchFileSnapshot('snapshots/db-objects.txt');
  });
});
