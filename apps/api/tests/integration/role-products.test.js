import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { ROLE_PRODUCTS, SHARED_ROLES } from '../../src/shared/staff-access/permissions.js';

/**
 * Roles of products an organization does not use (plan M1b PR 2, finding R1, decision 12; /auth/me:
 * R2, decision 23). They are not listed and not assignable; already stored ones stay stored but
 * grant nothing (no permissions, no roles shown, no branch scope) until the product is used again.
 * Example of the leak this closes: an HRS-only company that gave someone the Clinic manager role
 * gave them `users.read`, and so the staff list. Fictional data only.
 */
const { app, db } = setupTestApp();
const HRS_ROLES = Object.keys(ROLE_PRODUCTS).filter((r) => ROLE_PRODUCTS[r] === 'SUNTEK_MGT');
const OPR_ROLES = Object.keys(ROLE_PRODUCTS).filter((r) => ROLE_PRODUCTS[r] === 'SUNTEK_OPS');
let hrsOnly;
let oprOnly;
let both;

const as = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const signIn = async (org, roles, label) => {
  const user = await addUser(db, org.organization.id, roles, label);
  return { user, api: as((await login(app, user.email)).token) };
};
const ownerOf = async (org) => as((await login(app, org.owner.email)).token);
const storedRoles = (userId) =>
  sys(db, (x) => x('user_role_assignments').where({ user_id: userId }).orderBy('role_key'));
const setOps = (org, status) =>
  sys(db, async (x) => {
    const ops = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
    await x('organization_subscriptions')
      .where({ organization_id: org.organization.id, product_id: ops.id })
      .update({ status });
  });

beforeAll(async () => {
  hrsOnly = await createTenant(db, 'rph', { products: ['SUNTEK_MGT'] });
  oprOnly = await createTenant(db, 'rpo', { products: ['SUNTEK_OPS'] });
  both = await createTenant(db, 'rpb');
});
afterAll(() => db.destroy());

describe('every role belongs to exactly one product or is shared', () => {
  it('the role catalog and the product map agree', async () => {
    const { ROLE_KEYS } = await import('../../src/shared/staff-access/permissions.js');
    expect([...SHARED_ROLES, ...HRS_ROLES, ...OPR_ROLES].sort()).toEqual([...ROLE_KEYS].sort());
  });
});

describe('the role list', () => {
  it('an HRS-only organization sees shared and HRS roles only', async () => {
    const keys = (await (await ownerOf(hrsOnly)).get('/users/roles')).body.data.map((r) => r.key);
    expect(keys.sort()).toEqual([...SHARED_ROLES, ...HRS_ROLES].sort());
  });

  it('says which branch choices each role accepts, so the form offers only those', async () => {
    const roles = (await (await ownerOf(hrsOnly)).get('/users/roles')).body.data;
    const scope = Object.fromEntries(roles.map((r) => [r.key, r.branchScope]));
    expect(scope).toMatchObject({
      organization_owner: 'all',
      payroll_manager: 'branches',
      hr_manager: 'any',
    });
  });

  it('an OPR-only organization sees shared and OPR roles only', async () => {
    const keys = (await (await ownerOf(oprOnly)).get('/users/roles')).body.data.map((r) => r.key);
    expect(keys.sort()).toEqual([...SHARED_ROLES, ...OPR_ROLES].sort());
  });

  it('/auth/me lists only the products the organization uses', async () => {
    const me = await (await ownerOf(hrsOnly)).get('/auth/me');
    expect(me.body.products.map((p) => p.product)).toEqual(['SUNTEK_MGT']);
    expect(JSON.stringify(me.body)).not.toMatch(/SUNTEK_OPS|SUNTEK_TRANSPORT/);
  });
});

describe('assignment paths refuse roles of unused products like unknown roles', () => {
  it('creating a user', async () => {
    const owner = await ownerOf(hrsOnly);
    const res = await owner.post('/users', {
      fullName: 'Rhea Refused',
      email: 'rhea.refused@example.test',
      roles: [{ role: 'clinic_manager' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/Clinic manager/);
    const ok = await owner.post('/users', {
      fullName: 'Hari Allowed',
      email: 'hari.allowed@example.test',
      roles: [{ role: 'hr_manager' }],
    });
    expect(ok.status).toBe(201);
  });

  it('replacing roles', async () => {
    const owner = await ownerOf(oprOnly);
    const { user } = await signIn(oprOnly, ['receptionist'], 'rpo-rec');
    const res = await owner.put(`/users/${user.id}/roles`, {
      roles: [{ role: 'payroll_manager' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await storedRoles(user.id)).map((a) => a.role_key)).toEqual(['receptionist']);
  });
});

describe('an existing assignment of an unused product grants nothing', () => {
  it('a Clinic manager in an HRS-only company no longer reads the staff list', async () => {
    const { api } = await signIn(hrsOnly, ['clinic_manager'], 'rph-cm');
    expect((await api.get('/users')).status).toBe(403);
    const me = (await api.get('/auth/me')).body;
    expect(me.roles).toEqual([]);
    expect(me.permissions).toEqual([]);
  });

  it('mixed roles: only the used and shared roles count, and none of them is shown twice', async () => {
    const { api } = await signIn(hrsOnly, ['clinic_manager', 'hr_manager'], 'rph-mix');
    const me = (await api.get('/auth/me')).body;
    expect(me.roles.map((r) => r.role)).toEqual(['hr_manager']);
    expect(me.permissions).not.toContain('patients.read');
    expect(me.permissions).toContain('employees.read');
    expect((await api.get('/users')).status).toBe(200);
  });

  it('an unused organization-wide role does not widen a branch-limited role', async () => {
    const [east] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: hrsOnly.organization.id, name: 'East', code: 'EAST' })
        .returning('*'),
    );
    const { api } = await signIn(
      hrsOnly,
      ['clinic_manager', { role: 'hr_manager', branchId: east.id }],
      'rph-branch',
    );
    expect((await api.get('/auth/me')).body.branchIds).toEqual([east.id]);
  });

  it('a shared role is unaffected', async () => {
    const { api } = await signIn(hrsOnly, ['organization_admin', 'doctor'], 'rph-admin');
    const me = (await api.get('/auth/me')).body;
    expect(me.roles.map((r) => r.role)).toEqual(['organization_admin']);
    expect(me.branchIds).toBeNull();
  });

  it('the staff list does not show it, and replacing roles keeps it stored', async () => {
    const owner = await ownerOf(hrsOnly);
    const { user } = await signIn(hrsOnly, ['receptionist', 'team_leader'], 'rph-keep');
    const listed = (await owner.get('/users')).body.data.find((u) => u.id === user.id);
    expect(listed.roles.map((r) => r.role)).toEqual(['team_leader']);
    const res = await owner.put(`/users/${user.id}/roles`, { roles: [{ role: 'hr_manager' }] });
    expect(res.status).toBe(200);
    expect(res.body.roles.map((r) => r.role)).toEqual(['hr_manager']);
    expect((await storedRoles(user.id)).map((a) => a.role_key)).toEqual([
      'hr_manager',
      'receptionist',
    ]);
  });
});

describe('cancel and re-subscribe', () => {
  it('a cancelled product switches its roles off; re-subscribing brings them back unchanged', async () => {
    const { user, api } = await signIn(both, ['clinic_manager'], 'rpb-cm');
    expect((await api.get('/users')).status).toBe(200);
    await setOps(both, 'cancelled');
    try {
      expect((await api.get('/users')).status).toBe(403);
      expect((await api.get('/auth/me')).body.roles).toEqual([]);
      const keys = (await (await ownerOf(both)).get('/users/roles')).body.data.map((r) => r.key);
      expect(keys).not.toContain('clinic_manager');
    } finally {
      await setOps(both, 'active');
    }
    expect((await api.get('/users')).status).toBe(200);
    expect((await storedRoles(user.id)).map((a) => a.role_key)).toEqual(['clinic_manager']);
  });

  it('a suspended (read-only) product keeps its roles: people can still read', async () => {
    const { api } = await signIn(both, ['receptionist'], 'rpb-rec');
    await setOps(both, 'suspended');
    try {
      expect((await api.get('/auth/me')).body.roles.map((r) => r.role)).toEqual(['receptionist']);
      expect((await api.get('/patients')).status).toBe(200);
    } finally {
      await setOps(both, 'active');
    }
  });
});
