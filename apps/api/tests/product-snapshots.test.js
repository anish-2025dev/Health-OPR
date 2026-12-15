import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { ROLES } from '../src/shared/staff-access/permissions.js';
import { SRC, rel, stripComments, walk } from './helpers/ownership.js';

/**
 * Snapshots that prove the multi-product moves change nothing (plan M1a, K3 and the role snapshot).
 *
 * - Audit action names: stored in every organization's audit log and read by reports, so a move
 *   must never rename one.
 * - Role → permissions: what each role may do. A move must never widen or narrow a role.
 *
 * A snapshot proves "unchanged", not "correct". When a change is intended, regenerate with
 * `npx vitest run tests/product-snapshots.test.js -u` and review the diff in the pull request.
 */

/** Every audit action name written by the code (the literals in `action:` expressions). */
function auditActions() {
  const names = new Set();
  for (const file of walk(SRC)) {
    if (rel(file).includes('/db/migrations/')) continue;
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    for (const m of src.matchAll(/\baction:\s*([^\n]*(?:\n\s*[?:][^\n]*)*)/g))
      for (const lit of m[1].matchAll(/'([a-z_]+(?:\.[a-z_]+)+)'/g)) names.add(lit[1]);
  }
  return [...names].sort();
}

describe('product snapshots', () => {
  it('audit action names are unchanged', async () => {
    const actions = auditActions();
    expect(actions.length).toBeGreaterThan(150);
    await expect(`${actions.join('\n')}\n`).toMatchFileSnapshot('snapshots/audit-actions.txt');
  });

  // Changes, each with the owner's decision: hr_manager gained payroll.read (D1, 2026-12-15);
  // finance_manager, organization_admin and organization_owner gained finance.totals (D2, 2026-12-15).
  it('every role keeps exactly its permissions', async () => {
    const lines = Object.entries(ROLES)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, role]) => [
        `${key} (${role.label})`,
        ...[...role.permissions].sort().map((p) => `  ${p}`),
      ]);
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('snapshots/role-permissions.txt');
  });
});
