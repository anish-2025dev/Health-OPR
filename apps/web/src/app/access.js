/**
 * Who may open the team task board and the change-request queues. Hiding pages is a convenience;
 * the API enforces the same rules.
 */
export const canSeeTasks = (a) => a.can('tasks.read') || Boolean(a.me.employee?.isManager);
export const canSeeRequests = (a) =>
  a.can('shift_requests.read') ||
  a.can('profile_requests.read') ||
  Boolean(a.me.employee?.isManager);
