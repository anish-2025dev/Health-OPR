import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, localParts } from '../../src/core/time.js';
import { runTaskReminders } from '../../src/products/hrs/modules/reminders/task-deadlines.js';

// P7d: task review step and deadline reminders. Fictional data only.
const { app, db, sms } = setupTestApp();
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
});
const today = localParts(Date.now(), 'Asia/Kolkata').date;

let t;
let other;
let hr;
let manager;
let worker;
let workerApi;
let managerApi;

async function employeeToken(company, mobile) {
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
  return (
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`) })
  ).body.accessToken;
}
const inbox = async (a) => (await a.get('/me/messages')).body.data;

beforeAll(async () => {
  t = await createTenant(db, 'trev');
  other = await createTenant(db, 'trevb');
  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  manager = (
    await hr.post('/hr/employees', {
      fullName: 'Lata Lead',
      mobile: '9720000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
  ).body;
  worker = (
    await hr.post('/hr/employees', {
      fullName: 'Ravi Review',
      mobile: '9720000002',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
      reportingManagerId: manager.id,
    })
  ).body;
  managerApi = api(await employeeToken(t.organization.slug, '9720000001'));
  workerApi = api(await employeeToken(t.organization.slug, '9720000002'));
});
afterAll(() => db.destroy());

describe('review step', () => {
  let task;
  beforeAll(async () => {
    task = (
      await managerApi.post('/tasks', {
        title: 'Restock ward B',
        assignedToEmployeeId: worker.id,
        requiresReview: true,
      })
    ).body;
    expect(task.requiresReview).toBe(true);
  });

  it("the assignee's 'done' goes to review, and they cannot move it further", async () => {
    const done = await workerApi.patch(`/me/tasks/${task.id}/status`, { status: 'completed' });
    expect(done.body.status).toBe('in_review');
    expect(done.body.completedAt).toBeNull();
    const again = await workerApi.patch(`/me/tasks/${task.id}/status`, { status: 'in_progress' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('TASK_IN_REVIEW');
  });

  it('returning needs a comment; the assignee is told and can continue', async () => {
    expect((await managerApi.post(`/tasks/${task.id}/review`, { decision: 'return' })).status).toBe(
      400,
    );
    const back = await managerApi.post(`/tasks/${task.id}/review`, {
      decision: 'return',
      comment: 'Gloves are still missing',
    });
    expect(back.body).toMatchObject({
      status: 'in_progress',
      review: { comment: 'Gloves are still missing' },
    });
    expect((await inbox(workerApi))[0]).toMatchObject({
      title: 'Task returned: Restock ward B',
      priority: 'important',
    });
    await workerApi.patch(`/me/tasks/${task.id}/status`, { status: 'completed' }).expect(200);
  });

  it('only someone who manages the task reviews it; approval completes it', async () => {
    const outsider = api(
      (await login(app, (await addUser(db, t.organization.id, ['finance_manager'], 'fin')).email))
        .token,
    );
    expect((await outsider.post(`/tasks/${task.id}/review`, { decision: 'approve' })).status).toBe(
      404,
    );
    const otherHr = api(
      (await login(app, (await addUser(db, other.organization.id, ['hr_manager'], 'ohr')).email))
        .token,
    );
    expect((await otherHr.post(`/tasks/${task.id}/review`, { decision: 'approve' })).status).toBe(
      404,
    );
    const ok = await managerApi.post(`/tasks/${task.id}/review`, { decision: 'approve' });
    expect(ok.body.status).toBe('completed');
    expect(ok.body.completedAt).not.toBeNull();
    expect(
      (await managerApi.post(`/tasks/${task.id}/review`, { decision: 'approve' })).status,
    ).toBe(409);
    const closed = await workerApi.patch(`/me/tasks/${task.id}/status`, { status: 'in_progress' });
    expect(closed.body.error.code).toBe('TASK_APPROVED');
  });

  it('nobody reviews their own task', async () => {
    const own = (
      await hr.post('/tasks', {
        title: 'Lead task',
        assignedToEmployeeId: manager.id,
        requiresReview: true,
      })
    ).body;
    await managerApi.patch(`/me/tasks/${own.id}/status`, { status: 'completed' }).expect(200);
    const self = await managerApi.post(`/tasks/${own.id}/review`, { decision: 'approve' });
    expect([403, 404]).toContain(self.status);
    expect((await hr.post(`/tasks/${own.id}/review`, { decision: 'approve' })).body.status).toBe(
      'completed',
    );
  });

  it('without a review step, done is done (unchanged behaviour)', async () => {
    const plain = (
      await hr.post('/tasks', { title: 'Plain task', assignedToEmployeeId: worker.id })
    ).body;
    const res = await workerApi.patch(`/me/tasks/${plain.id}/status`, { status: 'completed' });
    expect(res.body.status).toBe('completed');
  });
});

/** Moves a task's deadline into the past, as if days had passed. */
const ageTask = (id, deadline) => sys(db, (x) => x('tasks').where({ id }).update({ deadline }));

describe('deadline reminders', () => {
  it('reminds the assignee the day before, and assignee + manager when overdue, once each', async () => {
    const soon = (
      await hr.post('/tasks', {
        title: 'Due tomorrow',
        assignedToEmployeeId: worker.id,
        deadline: addDays(today, 1),
      })
    ).body;
    const late = (
      await hr.post('/tasks', {
        title: 'Already late',
        assignedToEmployeeId: worker.id,
        deadline: today,
      })
    ).body;
    // A deadline cannot be set in the past; time passing makes the task late.
    await ageTask(late.id, addDays(today, -2));
    const later = (
      await hr.post('/tasks', {
        title: 'Next week',
        assignedToEmployeeId: worker.id,
        deadline: addDays(today, 7),
      })
    ).body;
    await runTaskReminders({ db });
    await runTaskReminders({ db }); // second run sends nothing new
    const rows = await sys(db, (x) =>
      x('task_reminders')
        .whereIn('task_id', [soon.id, late.id, later.id])
        .select('task_id', 'kind', 'recipients'),
    );
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.task_id === soon.id)).toMatchObject({
      kind: 'due_soon',
      recipients: 1,
    });
    expect(rows.find((r) => r.task_id === late.id)).toMatchObject({
      kind: 'overdue',
      recipients: 2,
    });
    const titles = (await inbox(workerApi)).map((m) => m.title);
    expect(titles.filter((x) => x === 'Task due tomorrow: Due tomorrow')).toHaveLength(1);
    expect(titles.filter((x) => x === 'Task overdue: Already late')).toHaveLength(1);
    expect((await inbox(managerApi)).map((m) => m.title)).toContain('Task overdue: Already late');
  });

  it('a new deadline allows a new reminder; finished tasks get none', async () => {
    const task = (
      await hr.post('/tasks', {
        title: 'Moved deadline',
        assignedToEmployeeId: worker.id,
        deadline: addDays(today, 1),
      })
    ).body;
    await runTaskReminders({ db });
    // The deadline is not allowed in the past through the API: let a day pass instead.
    await ageTask(task.id, addDays(today, -1));
    await runTaskReminders({ db });
    const kinds = (await sys(db, (x) => x('task_reminders').where({ task_id: task.id }))).map(
      (r) => r.kind,
    );
    expect(kinds.sort()).toEqual(['due_soon', 'overdue']);
    const done = (
      await hr.post('/tasks', {
        title: 'Finished',
        assignedToEmployeeId: worker.id,
        deadline: today,
      })
    ).body;
    await ageTask(done.id, addDays(today, -1));
    await workerApi.patch(`/me/tasks/${done.id}/status`, { status: 'completed' }).expect(200);
    await runTaskReminders({ db });
    expect(await sys(db, (x) => x('task_reminders').where({ task_id: done.id }))).toHaveLength(0);
  });
});
