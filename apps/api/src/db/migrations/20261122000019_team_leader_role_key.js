/**
 * Migration 19: allow the `team_leader` role in user_role_assignments.
 *
 * The role exists in code (`staff-access/permissions.js`) but the database check constraint from
 * migration 1 lists only the original roles, so assigning it failed with a constraint violation.
 * Forward migration: migration 1 is deployed and is never edited.
 */

const ROLES_V1 = [
  'organization_owner',
  'organization_admin',
  'clinic_manager',
  'receptionist',
  'doctor',
  'nurse',
  'hr_manager',
  'payroll_manager',
  'department_manager',
  'employee',
];

const check = (roles) => `CHECK (role_key IN (${roles.map((r) => `'${r}'`).join(', ')}))`;

export async function up(knex) {
  await knex.raw(
    'ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check',
  );
  await knex.raw(
    `ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check ${check([
      ...ROLES_V1,
      'team_leader',
    ])}`,
  );
}

export async function down(knex) {
  // Never delete role assignments to make a rollback pass.
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  const { rows } = await knex.raw(
    "SELECT count(*)::int AS n FROM user_role_assignments WHERE role_key = 'team_leader'",
  );
  if (rows[0].n > 0) {
    throw new Error(
      `${rows[0].n} team_leader role assignment(s) exist; reassign them before rolling back migration 19`,
    );
  }
  await knex.raw(
    'ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check',
  );
  await knex.raw(
    `ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check ${check(ROLES_V1)}`,
  );
}
