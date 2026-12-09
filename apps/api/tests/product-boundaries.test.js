import { describe, expect, it } from 'vitest';
import path from 'node:path';
import {
  API_ROOT,
  COMPOSITION_ROOTS,
  SHARED_TABLES,
  SRC,
  computedImports,
  importsOf,
  migrationTables,
  ownerOfFile,
  rel,
  tableOwnerFor,
  tableOwners,
  tablesUsedBy,
  unownedModules,
  usesWithSystem,
  variableTableCalls,
  walk,
} from './helpers/ownership.js';

/**
 * Product boundaries (multi-product plan test rules 1 and 2, ADR 0012).
 *
 * - Imports: a product imports only shared code and itself; shared code imports no product.
 * - Tables: a product reads and writes only its own tables and the shared ones. Ownership comes from
 *   the migrations (helpers/ownership.js), not from the product.
 * - `withSystem` (RLS bypass): never in product code; products will use named system lookups (M4).
 *
 * Today's couplings were recorded on 2026-12-09, each with the phase that removes it. An exception that no longer matches anything fails the test, so it is deleted when fixed.
 * Adding an exception needs the owner's approval (ADR 0012).
 */

const IMPORT_EXCEPTIONS = [
  {
    from: 'src/modules/analytics/index.js',
    to: 'src/modules/tasks/calc.js',
    why: 'C3: workforce analytics section uses HRS task rules',
    until: 'M2c (sections move into products)',
  },
  {
    from: 'src/api/v1/index.js',
    to: 'src/modules/otp/index.js',
    why: 'Employee sign-in (shared /auth) sends its code through the HRS OTP service',
    until: 'M5 (employee sign-in moves into HRS)',
  },
];

const TABLE_EXCEPTIONS = [
  {
    file: 'src/modules/clinic/routes.js',
    tables: ['departments'],
    why: 'C1: doctors keep an optional HRS department (FK kept, decision 2)',
    until: 'dated exception; reviewed at each separation step',
  },
  {
    file: 'src/modules/authentication/auth.service.js',
    tables: ['employees'],
    why: 'C2: signed-in context reads the employee record',
    until: 'M2c (HRS authContext hook)',
  },
  {
    file: 'src/modules/authentication/employee-login.js',
    tables: ['employees', 'employee_device_registrations'],
    why: 'C2: employee mobile-code sign-in lives in shared authentication',
    until: 'M5 (becomes an HRS sign-in method)',
  },
  {
    file: 'src/modules/analytics/index.js',
    tables: [
      'appointments',
      'attendance_days',
      'claim_repayments',
      'departments',
      'doctors',
      'employee_claims',
      'employees',
      'leave_requests',
      'leave_types',
      'patients',
      'payroll_items',
      'payroll_runs',
      'queue_entries',
      'tasks',
    ],
    why: 'C3: workforce, clinic and owner analytics sections live in shared analytics',
    until: 'M2c (sections move into products)',
  },
  {
    file: 'src/modules/platform/index.js',
    tables: ['employees', 'patients'],
    why: 'C6: the platform console counts employees and patients itself',
    until: 'M2c (usage counts come from products)',
  },
];

const WITH_SYSTEM_EXCEPTIONS = [
  { file: 'src/modules/clinic/routes.js', why: 'queue entry by tracking code' },
  { file: 'src/modules/patient-accounts/index.js', why: 'patient sign-in and hospital links' },
  { file: 'src/modules/patients/portal.routes.js', why: 'hospital by slug' },
  { file: 'src/modules/reminders/task-deadlines.js', why: 'job over all organizations' },
  { file: 'src/modules/retention/claim-files.js', why: 'job over all attachments' },
  { file: 'src/modules/whatsapp/routes.js', why: 'retry scan; channel by phone-number ID' },
].map((e) => ({ ...e, until: 'M4 (named system lookups in shared/)' }));

/** `trx(table)` where `table` comes from a literal list in the same file, which the scan reads. */
const VARIABLE_TABLE_EXCEPTIONS = [
  'src/modules/hr-employees/import.js',
  'src/modules/hr-employees/index.js',
  'src/modules/org-structure/index.js',
  'src/modules/platform/index.js',
];

const sourceFiles = walk(SRC).filter((f) => !f.includes(`${path.sep}migrations${path.sep}`));
const owners = tableOwners();

/** Product files (owner `hrs` or `opr`) with their owner. */
const productFiles = sourceFiles
  .map((f) => ({ abs: f, rel: rel(f), owner: ownerOfFile(rel(f)) }))
  .filter((f) => f.owner && f.owner !== 'shared');

describe('ownership is complete', () => {
  it('every module folder and router file has an owner', () => {
    expect(unownedModules()).toEqual([]);
    const unowned = sourceFiles.map(rel).filter((r) => !ownerOfFile(r));
    expect(unowned).toEqual([]);
  });

  it('every table created by a migration has exactly one owner', () => {
    const tables = migrationTables();
    const missing = tables.filter((t) => !tableOwnerFor(t.table, t.file));
    expect(missing).toEqual([]);
    const created = tables.map((t) => t.table);
    expect(new Set(created).size).toBe(created.length);
  });

  it('the shared table list is closed and every shared table exists', () => {
    // 19 with `roles` (plan M3a, migration 41; ADR 0012).
    expect(SHARED_TABLES).toHaveLength(19);
    const created = new Set(migrationTables().map((t) => t.table));
    expect(SHARED_TABLES.filter((t) => !created.has(t))).toEqual([]);
  });

  it('a table from a later migration takes its owner from the file name', () => {
    expect(tableOwnerFor('retail_orders', '20270101000041_retail_orders.js')).toBe(null);
    expect(tableOwnerFor('shift_swaps', '20270101000041_hrs_shift_swaps.js')).toBe('hrs');
    expect(tableOwnerFor('ward_rounds', '20270101000041_opr_ward_rounds.js')).toBe('opr');
    expect(tableOwnerFor('organizations', '20270101000041_opr_whatever.js')).toBe('shared');
  });
});

describe('imports (rule 1)', () => {
  const violations = [];
  for (const f of sourceFiles) {
    const from = rel(f);
    if (COMPOSITION_ROOTS.includes(from)) continue;
    const owner = ownerOfFile(from);
    for (const to of importsOf(f)) {
      const target = ownerOfFile(to);
      if (target && target !== 'shared' && target !== owner) violations.push({ from, to });
    }
  }
  const allowed = (v) => IMPORT_EXCEPTIONS.some((e) => e.from === v.from && e.to === v.to);

  it('no product imports another product, and shared code imports no product', () => {
    expect(violations.filter((v) => !allowed(v))).toEqual([]);
  });

  it('every import exception is still needed', () => {
    const stale = IMPORT_EXCEPTIONS.filter(
      (e) => !violations.some((v) => allowed(v) && v.from === e.from),
    );
    expect(stale).toEqual([]);
  });

  it('no import path is computed at runtime', () => {
    const computed = sourceFiles.flatMap((f) => computedImports(f).map((c) => `${rel(f)}: ${c}`));
    expect(computed).toEqual([]);
  });

  it('the registry files exist and are the only composition roots', () => {
    for (const r of COMPOSITION_ROOTS) expect(ownerOfFile(r)).toBe('shared');
  });
});

describe('tables (rule 2)', () => {
  const uses = sourceFiles.map((f) => {
    const r = rel(f);
    const owner = ownerOfFile(r);
    const foreign = tablesUsedBy(f, owners).filter((t) => {
      const o = owners.get(t);
      return o !== 'shared' && o !== owner;
    });
    return { file: r, foreign: foreign.sort() };
  });

  it("code reads and writes only its own product's tables and shared tables", () => {
    const bad = uses
      .map((u) => {
        const exc = TABLE_EXCEPTIONS.find((e) => e.file === u.file);
        return { file: u.file, tables: u.foreign.filter((t) => !exc?.tables.includes(t)) };
      })
      .filter((u) => u.tables.length);
    expect(bad).toEqual([]);
  });

  it('every table exception is still needed, table by table', () => {
    const stale = TABLE_EXCEPTIONS.flatMap((e) => {
      const used = uses.find((u) => u.file === e.file)?.foreign ?? [];
      return e.tables.filter((t) => !used.includes(t)).map((t) => `${e.file}: ${t}`);
    });
    expect(stale).toEqual([]);
  });

  it('no query uses a table name built at runtime, except listed literal lists', () => {
    const dynamic = sourceFiles
      .filter((f) => variableTableCalls(f).length)
      .map(rel)
      .filter((r) => !VARIABLE_TABLE_EXCEPTIONS.includes(r));
    expect(dynamic).toEqual([]);
    for (const r of VARIABLE_TABLE_EXCEPTIONS)
      expect(variableTableCalls(path.join(API_ROOT, r)).length).toBeGreaterThan(0);
  });
});

describe('withSystem (rule 1)', () => {
  const callers = productFiles.filter((f) => usesWithSystem(f.abs)).map((f) => f.rel);

  it('product code does not use the RLS bypass, except today’s listed callers', () => {
    const listed = WITH_SYSTEM_EXCEPTIONS.map((e) => e.file);
    expect(callers.filter((c) => !listed.includes(c))).toEqual([]);
  });

  it('every withSystem exception is still needed', () => {
    expect(WITH_SYSTEM_EXCEPTIONS.filter((e) => !callers.includes(e.file))).toEqual([]);
  });
});

describe('exceptions are documented', () => {
  it('every exception says why and until when', () => {
    for (const e of [...IMPORT_EXCEPTIONS, ...TABLE_EXCEPTIONS, ...WITH_SYSTEM_EXCEPTIONS]) {
      expect(e.why, JSON.stringify(e)).toBeTruthy();
      expect(e.until, JSON.stringify(e)).toBeTruthy();
    }
  });
});

/**
 * Seeds, sample scripts and test set-up are scanned too (plan rule 2). The sample hospital seeds
 * both products on purpose; this list records which products each file touches, so a file that
 * starts writing another product's tables fails here until the change is reviewed.
 */
const SCRIPT_PRODUCTS = {
  'apps/api/scripts/bootstrap.js': [],
  'apps/api/scripts/create-organization.js': [],
  'apps/api/scripts/create-platform-admin.js': [],
  'apps/api/scripts/sample-check-pages.js': ['hrs', 'opr'],
  'apps/api/scripts/sample-seed-hms.js': ['opr'],
  'apps/api/scripts/sample-seed-more.js': ['hrs', 'opr'],
  'apps/api/scripts/seed-guard.js': [],
  'apps/api/scripts/seed-sample.js': ['hrs', 'opr'],
  'apps/api/tests/integration/helpers.js': [],
  'e2e/seed.js': [],
  'e2e/support/fixtures.js': ['hrs', 'opr'],
};

describe('seeds and test set-up (rule 2)', () => {
  const repo = path.resolve(API_ROOT, '../..');
  const files = [
    ...walk(path.join(API_ROOT, 'scripts')),
    path.join(API_ROOT, 'tests/integration/helpers.js'),
    path.join(repo, 'e2e/seed.js'),
    ...walk(path.join(repo, 'e2e/support')),
  ];

  it('each file touches only the products recorded for it, and every file is recorded', () => {
    const actual = Object.fromEntries(
      files.map((f) => [
        path.relative(repo, f).split(path.sep).join('/'),
        [...new Set(tablesUsedBy(f, owners).map((t) => owners.get(t)))]
          .filter((o) => o !== 'shared')
          .sort(),
      ]),
    );
    expect(actual).toEqual(SCRIPT_PRODUCTS);
  });
});
