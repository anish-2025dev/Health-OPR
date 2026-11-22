/**
 * Migration 30: leave approver per leave type and "request more information" (P7, SRS leave gaps).
 *
 * - leave_types.approver: who decides requests of this type.
 *     manager          the employee's reporting manager / team leader (HR may also decide) — today's 1 level
 *     manager_then_hr  reporting manager first, then HR                                   — today's 2 levels
 *     hr               HR only
 *     owner            an organization owner only
 *   Backfilled from approval_levels so existing types behave exactly as before (risk R-10).
 *   approval_levels is kept in step (2 only for manager_then_hr).
 * - leave_requests.info_*: an approver may ask the employee a question; the request stays pending
 *   and cannot be approved until the employee answers (it can still be rejected or cancelled).
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE leave_types
      ADD COLUMN approver text NOT NULL DEFAULT 'manager'
        CHECK (approver IN ('manager', 'manager_then_hr', 'hr', 'owner'));
    UPDATE leave_types SET approver = 'manager_then_hr' WHERE approval_levels = 2;

    ALTER TABLE leave_requests
      ADD COLUMN info_question text CHECK (length(info_question) BETWEEN 3 AND 500),
      ADD COLUMN info_asked_by_user_id uuid,
      ADD COLUMN info_asked_at timestamptz,
      ADD COLUMN info_answer text CHECK (length(info_answer) BETWEEN 1 AND 1000),
      ADD COLUMN info_answered_at timestamptz,
      ADD CONSTRAINT leave_requests_org_info_asked_by_fkey
        FOREIGN KEY (organization_id, info_asked_by_user_id) REFERENCES users (organization_id, id);
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE leave_requests
      DROP CONSTRAINT IF EXISTS leave_requests_org_info_asked_by_fkey,
      DROP COLUMN IF EXISTS info_answered_at,
      DROP COLUMN IF EXISTS info_answer,
      DROP COLUMN IF EXISTS info_asked_at,
      DROP COLUMN IF EXISTS info_asked_by_user_id,
      DROP COLUMN IF EXISTS info_question;
    ALTER TABLE leave_types DROP COLUMN IF EXISTS approver;
  `);
}
