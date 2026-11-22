/**
 * Migration 29: message priority (P7, SRS notification priority). 'important' messages are shown
 * first and highlighted in the employee's inbox. Delivery state is already per recipient
 * (read_at, sms_status); senders can now see it per person.
 */
export async function up(knex) {
  await knex.raw(`
    ALTER TABLE employee_messages
      ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important'));
  `);
}

export async function down(knex) {
  await knex.raw('ALTER TABLE employee_messages DROP COLUMN IF EXISTS priority');
}
