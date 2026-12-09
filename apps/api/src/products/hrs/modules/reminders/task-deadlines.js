import { withTenant } from '../../../../core/db.js';
import { activeOrganizationsForJobs } from '../../../../shared/system-lookups.js';
import { addDays, localParts } from '../../../../core/time.js';
import { createEmployeeMessage } from '../messages/index.js';
import { recordAudit } from '../../../../shared/audit/index.js';

/**
 * Task deadline reminders (P7). Cross-tenant background job (like the subscription expiry warning):
 * - due_soon: the day before the deadline, an in-app message to the assignee;
 * - overdue: after the deadline has passed, to the assignee and their reporting manager.
 * Each reminder is sent once per (task, kind, deadline): the task_reminders unique key makes it
 * idempotent on several servers and after a restart; a new deadline allows new reminders.
 * Dates use each organization's timezone. Messages carry the task title only.
 */
const OPEN = ['pending', 'in_progress', 'on_hold'];

export async function runTaskReminders({ db, logger, now = Date.now() }) {
  const orgs = await activeOrganizationsForJobs(db);
  let sent = 0;
  for (const org of orgs) {
    const today = localParts(now, org.timezone || 'Asia/Kolkata').date;
    const tomorrow = addDays(today, 1);
    sent += await withTenant(db, org.id, async (trx) => {
      const due = await trx('tasks as t')
        .join('employees as e', 'e.id', 't.assigned_to_employee_id')
        .where({ 't.organization_id': org.id, 't.is_archived': false })
        .whereIn('t.status', OPEN)
        .whereIn('e.employment_status', ['active', 'on_notice'])
        .where((w) => w.where('t.deadline', tomorrow).orWhere('t.deadline', '<', today))
        .select('t.id', 't.title', 't.deadline', 'e.id as employee_id', 'e.reporting_manager_id');
      let count = 0;
      for (const task of due) {
        const kind = task.deadline < today ? 'overdue' : 'due_soon';
        const [claimed] = await trx('task_reminders')
          .insert({ organization_id: org.id, task_id: task.id, kind, deadline: task.deadline })
          .onConflict(['task_id', 'kind', 'deadline'])
          .ignore()
          .returning('id');
        if (!claimed) continue; // already reminded for this deadline
        const recipients = [task.employee_id];
        if (kind === 'overdue' && task.reporting_manager_id)
          recipients.push(task.reporting_manager_id);
        await createEmployeeMessage(trx, org.id, {
          senderUserId: null,
          senderLabel: 'Tasks',
          category: 'general',
          title:
            kind === 'due_soon'
              ? `Task due tomorrow: ${task.title}`
              : `Task overdue: ${task.title}`,
          body:
            kind === 'due_soon'
              ? `This task is due on ${task.deadline}. Open My tasks to update it.`
              : `This task was due on ${task.deadline} and is not finished yet.`,
          audienceType: 'system',
          audienceLabel: 'Task reminder',
          employeeIds: recipients,
          priority: kind === 'overdue' ? 'important' : 'normal',
        });
        await trx('task_reminders')
          .where({ id: claimed.id })
          .update({ recipients: recipients.length });
        await recordAudit(trx, {
          organizationId: org.id,
          action: `task.reminder_${kind}`,
          entityType: 'task',
          entityId: task.id,
          metadata: { recipients: recipients.length },
        });
        count += 1;
      }
      return count;
    });
  }
  if (sent) logger?.info({ job: 'task_deadline_reminders', sent }, 'task reminders sent');
  return sent;
}
