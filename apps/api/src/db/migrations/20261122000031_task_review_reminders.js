/**
 * Migration 31: task review step and deadline reminders (P7, SRS task gaps).
 *
 * - tasks.requires_review: when set, the assignee's "done" puts the task `in_review`; the assigner,
 *   a manager of the assignee or tasks.manage approves (completed) or returns it (in_progress) with a
 *   comment. Nobody reviews their own task.
 * - task_reminders: one row per (task, kind, deadline) so the hourly job sends each reminder once,
 *   even on several servers or after a restart. A changed deadline allows new reminders.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";
const STATUSES = (extra) =>
  ['pending', 'in_progress', 'on_hold', 'completed', 'cancelled', ...extra]
    .map((s) => `'${s}'`)
    .join(', ');

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
    ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK (status IN (${STATUSES(['in_review'])}));
    ALTER TABLE tasks
      ADD COLUMN requires_review boolean NOT NULL DEFAULT false,
      ADD COLUMN review_comment text CHECK (length(review_comment) <= 1000),
      ADD COLUMN reviewed_by_user_id uuid,
      ADD COLUMN reviewed_at timestamptz,
      ADD CONSTRAINT tasks_org_reviewed_by_fkey
        FOREIGN KEY (organization_id, reviewed_by_user_id) REFERENCES users (organization_id, id);

    CREATE TABLE task_reminders (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      task_id          uuid NOT NULL,
      kind             text NOT NULL CHECK (kind IN ('due_soon', 'overdue')),
      deadline         date NOT NULL,
      recipients       integer NOT NULL DEFAULT 0,
      created_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (task_id, kind, deadline),
      FOREIGN KEY (organization_id, task_id) REFERENCES tasks (organization_id, id)
    );
    ALTER TABLE task_reminders ENABLE ROW LEVEL SECURITY;
    ALTER TABLE task_reminders FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON task_reminders
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  await knex.raw(`
    DROP TABLE IF EXISTS task_reminders;
    UPDATE tasks SET status = 'in_progress' WHERE status = 'in_review';
    ALTER TABLE tasks
      DROP CONSTRAINT IF EXISTS tasks_org_reviewed_by_fkey,
      DROP COLUMN IF EXISTS reviewed_at,
      DROP COLUMN IF EXISTS reviewed_by_user_id,
      DROP COLUMN IF EXISTS review_comment,
      DROP COLUMN IF EXISTS requires_review;
    ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
    ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK (status IN (${STATUSES([])}));
  `);
}
