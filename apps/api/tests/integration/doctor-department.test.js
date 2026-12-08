import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// Plan decision 2: the doctors -> departments foreign key is the one allowed cross-product link
// (C1). Deleting a department must only empty the doctor's department; the doctor stays.
const { app, db } = setupTestApp();
let t;
let owner;

beforeAll(async () => {
  t = await createTenant(db, 'docdep');
  owner = (await login(app, t.owner.email)).token;
});
afterAll(() => db.destroy());

describe("a doctor's department", () => {
  it('deleting the department empties it on the doctor and keeps the doctor', async () => {
    const dept = await request(app)
      .post('/api/v1/departments')
      .set(bearer(owner))
      .send({ name: 'Cardiology (test)' })
      .expect(201);
    const doctor = await request(app)
      .post('/api/v1/doctors')
      .set(bearer(owner))
      .send({ displayName: 'Dr Dept Test', branchId: t.branch.id, departmentId: dept.body.id })
      .expect(201);
    const before = await sys(db, (x) => x('doctors').where({ id: doctor.body.id }).first());
    expect(before.department_id).toBe(dept.body.id);

    await sys(db, (x) => x('departments').where({ id: dept.body.id }).delete());

    const after = await sys(db, (x) => x('doctors').where({ id: doctor.body.id }).first());
    expect(after).toMatchObject({
      department_id: null,
      organization_id: t.organization.id,
      display_name: 'Dr Dept Test',
    });
  });
});
