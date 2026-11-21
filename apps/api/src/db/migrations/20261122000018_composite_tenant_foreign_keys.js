/**
 * Migration 18: tenant-safe foreign keys for the tables added in migrations 14–17.
 *
 * Migrations 14–16 created single-column foreign keys (for example tasks.assigned_to_employee_id →
 * employees.id), so the database did not stop a row from pointing at another organization's row. All
 * earlier migrations use composite (organization_id, id) keys; this brings the newer tables in line.
 *
 * This is a forward migration on purpose: whether 14–17 have already run on a deployed database is
 * not verified, and applied migrations are never edited.
 *
 * Safety:
 * - Before changing anything it counts rows that already point across organizations. If any exist it
 *   stops with an error and changes nothing (data is never deleted or rewritten by this migration).
 * - Dropping the old single-column constraints removes no data.
 * - Nullable columns stay optional (MATCH SIMPLE: a NULL reference is not checked).
 *
 * It also fixes migration 17: `ON DELETE SET NULL` on the composite key (organization_id,
 * department_id) would try to null organization_id too (NOT NULL), so deleting a department linked to
 * a doctor failed. `SET NULL (department_id)` clears only the department (PostgreSQL 15+).
 */

// [table, column, referenced table, on delete]
const LINKS = [
  ['tasks', 'branch_id', 'branches', null],
  ['tasks', 'department_id', 'departments', null],
  ['tasks', 'assigned_to_employee_id', 'employees', null],
  ['tasks', 'assigned_by_user_id', 'users', null],
  ['tasks', 'created_by_user_id', 'users', null],
  ['task_comments', 'task_id', 'tasks', 'CASCADE'],
  ['task_comments', 'author_user_id', 'users', null],
  ['task_comments', 'author_employee_id', 'employees', null],
  ['employee_claims', 'employee_id', 'employees', null],
  ['employee_claims', 'decided_by_user_id', 'users', null],
  ['employee_device_registrations', 'employee_id', 'employees', null],
  ['shift_change_requests', 'employee_id', 'employees', null],
  ['shift_change_requests', 'swap_with_employee_id', 'employees', null],
  ['shift_change_requests', 'current_shift_id', 'shifts', null],
  ['shift_change_requests', 'requested_shift_id', 'shifts', null],
  ['shift_change_requests', 'decided_by_user_id', 'users', null],
  ['profile_update_requests', 'employee_id', 'employees', null],
  ['profile_update_requests', 'decided_by_user_id', 'users', null],
];

const newName = (table, column) => `${table}_org_${column}_fkey`;
const oldName = (table, column) => `${table}_${column}_foreign`;

export async function up(knex) {
  // The migration role is subject to forced RLS; read across organizations for the safety check.
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");

  const problems = [];
  for (const [table, column, ref] of LINKS) {
    const { rows } = await knex.raw(
      `SELECT count(*)::int AS n FROM ?? t JOIN ?? r ON r.id = t.?? WHERE r.organization_id <> t.organization_id`,
      [table, ref, column],
    );
    if (rows[0].n > 0) problems.push(`${table}.${column}: ${rows[0].n} row(s)`);
  }
  if (problems.length) {
    throw new Error(
      `Rows reference another organization; fix them by hand before re-running migration 18: ${problems.join('; ')}`,
    );
  }

  await knex.raw(
    'ALTER TABLE tasks ADD CONSTRAINT tasks_organization_id_id_key UNIQUE (organization_id, id)',
  );

  for (const [table, column, ref, onDelete] of LINKS) {
    await knex.raw(
      `ALTER TABLE ?? ADD CONSTRAINT ?? FOREIGN KEY (organization_id, ??) REFERENCES ?? (organization_id, id)${
        onDelete ? ` ON DELETE ${onDelete}` : ''
      }`,
      [table, newName(table, column), column, ref],
    );
    await knex.raw('ALTER TABLE ?? DROP CONSTRAINT IF EXISTS ??', [table, oldName(table, column)]);
  }

  await knex.raw(
    'ALTER TABLE doctors DROP CONSTRAINT IF EXISTS doctors_organization_id_department_id_fkey',
  );
  await knex.raw(`
    ALTER TABLE doctors
      ADD CONSTRAINT doctors_organization_id_department_id_fkey
      FOREIGN KEY (organization_id, department_id)
      REFERENCES departments (organization_id, id)
      ON DELETE SET NULL (department_id)
  `);
}

export async function down(knex) {
  await knex.raw(
    'ALTER TABLE doctors DROP CONSTRAINT IF EXISTS doctors_organization_id_department_id_fkey',
  );
  await knex.raw(`
    ALTER TABLE doctors
      ADD CONSTRAINT doctors_organization_id_department_id_fkey
      FOREIGN KEY (organization_id, department_id)
      REFERENCES departments (organization_id, id)
      ON DELETE SET NULL
  `);

  for (const [table, column, ref, onDelete] of [...LINKS].reverse()) {
    await knex.raw('ALTER TABLE ?? DROP CONSTRAINT IF EXISTS ??', [table, newName(table, column)]);
    await knex.raw(
      `ALTER TABLE ?? ADD CONSTRAINT ?? FOREIGN KEY (??) REFERENCES ?? (id)${
        onDelete ? ` ON DELETE ${onDelete}` : ''
      }`,
      [table, oldName(table, column), column, ref],
    );
  }
  await knex.raw('ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_organization_id_id_key');
}
