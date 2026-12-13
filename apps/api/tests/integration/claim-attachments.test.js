import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, enableLoans, login, setupTestApp, sys } from './helpers.js';
import { runAttachmentRetention } from '../../src/products/hrs/modules/retention/claim-files.js';

// P7a: claim evidence files (owner decisions 2026-11-22). Fake file bytes only; no real documents.
const { app, db, sms, storage } = setupTestApp();
const DAY = 86_400_000;

const jpeg = (size = 2000) => {
  const b = Buffer.alloc(size, 7);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const pdf = (size = 3000) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(size, 32)]);

let t;
let other;
let hr;
let otherHr;
let finance;
let workerToken;
let colleagueToken;

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  del: (url) => request(app).delete(`/api/v1${url}`).set(bearer(token)),
  upload: (url, bytes, name = 'bill.jpg') =>
    request(app)
      .post(`/api/v1${url}`)
      .set(bearer(token))
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', name)
      .send(bytes),
});
const binary = (req) =>
  req.buffer(true).parse((res, cb) => {
    const chunks = [];
    res.on('data', (d) => chunks.push(d));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

async function employeeToken(company, mobile) {
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
  const res = await request(app)
    .post('/api/v1/auth/employee/verify-otp')
    .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`) });
  return res.body.accessToken;
}
const staff = async (orgId, roles, label) =>
  (await login(app, (await addUser(db, orgId, roles, label)).email)).token;
const newClaim = (token, body = {}) =>
  api(token).post('/me/claims', { claimType: 'insurance', purpose: 'Hospital bill', ...body });
const rowsFor = (claimId) => sys(db, (x) => x('claim_attachments').where({ claim_id: claimId }));

beforeAll(async () => {
  t = await createTenant(db, 'att');
  other = await createTenant(db, 'attb');
  await enableLoans(db, t.organization.id);
  hr = await staff(t.organization.id, ['hr_manager'], 'hr');
  otherHr = await staff(other.organization.id, ['hr_manager'], 'ohr');
  finance = await staff(t.organization.id, ['finance_manager'], 'fin');
  for (const [name, mobile] of [
    ['Asha Attach', '9670000001'],
    ['Colin Colleague', '9670000002'],
  ]) {
    await api(hr)
      .post('/hr/employees', {
        fullName: name,
        mobile,
        branchId: t.branch.id,
        joiningDate: '2025-01-01',
      })
      .expect(201);
  }
  workerToken = await employeeToken(t.organization.slug, '9670000001');
  colleagueToken = await employeeToken(t.organization.slug, '9670000002');
});
afterAll(() => db.destroy());

describe('uploading evidence', () => {
  let claim;
  beforeAll(async () => {
    claim = (await newClaim(workerToken)).body;
  });

  it('stores a photo outside the database and lists it on the request', async () => {
    const res = await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      contentType: 'image/jpeg',
      fileName: 'bill.jpg',
      sizeBytes: 2000,
    });
    const [row] = await rowsFor(claim.id);
    expect(row.storage_key).toBe(`${t.organization.id}/claims/${claim.id}/${row.id}`);
    expect(storage.files.get(row.storage_key).body.length).toBe(2000);
    const mine = await api(workerToken).get(`/me/claims/${claim.id}`);
    expect(mine.body.attachments).toHaveLength(1);
    const list = await api(hr).get('/hr/claims?status=pending');
    expect(list.body.data.find((c) => c.id === claim.id).attachments).toHaveLength(1);
  });

  it('checks the real file type, not the name, and the size limits', async () => {
    const url = `/me/claims/${claim.id}/attachments`;
    const fake = await api(workerToken).upload(
      url,
      Buffer.from('<html><script>x</script></html>'),
      'x.jpg',
    );
    expect(fake.status).toBe(415);
    expect(fake.body.error.code).toBe('UNSUPPORTED_FILE');
    const bigPhoto = await api(workerToken).upload(url, jpeg(1024 * 1024 + 1));
    expect(bigPhoto.status).toBe(413);
    expect(bigPhoto.body.error.code).toBe('FILE_TOO_LARGE');
    const bigPdf = await api(workerToken).upload(url, pdf(5 * 1024 * 1024 + 10), 'a.pdf');
    expect(bigPdf.status).toBe(413);
    const ok = await api(workerToken).upload(url, pdf(), 'quote.pdf');
    expect(ok.status).toBe(201);
    expect(ok.body.contentType).toBe('application/pdf');
  });

  it('cleans file names and never puts them in the storage key', async () => {
    const res = await api(workerToken).upload(
      `/me/claims/${claim.id}/attachments`,
      jpeg(),
      '../../etc/passwd<script>.exe',
    );
    expect(res.status).toBe(201);
    expect(res.body.fileName).toBe('etcpasswdscript.jpg');
    const rows = await rowsFor(claim.id);
    expect(rows.every((r) => !r.storage_key.includes('passwd'))).toBe(true);
  });

  it('allows at most 3 files per request', async () => {
    const res = await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TOO_MANY_FILES');
  });

  it('the employee can remove a file while the request is pending', async () => {
    const [first] = await rowsFor(claim.id);
    expect(
      (await api(workerToken).del(`/me/claims/${claim.id}/attachments/${first.id}`)).status,
    ).toBe(204);
    expect(storage.files.has(first.storage_key)).toBe(false);
    expect(
      (await api(workerToken).get(`/me/claims/${claim.id}/attachments/${first.id}`)).status,
    ).toBe(404);
  });
});

describe('who can see or change the files', () => {
  let claim;
  let file;
  beforeAll(async () => {
    claim = (await newClaim(workerToken)).body;
    file = (await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg(1500))).body;
  });

  it('the employee and HR can download it, as an attachment, and HR views are audited', async () => {
    const own = await binary(api(workerToken).get(`/me/claims/${claim.id}/attachments/${file.id}`));
    expect(own.status).toBe(200);
    expect(own.body.length).toBe(1500);
    const res = await binary(api(hr).get(`/hr/claims/${claim.id}/attachments/${file.id}`));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: claim.id, action: 'claim.attachment_viewed' }),
    );
    expect(audit).toHaveLength(1);
  });

  it("a colleague cannot see, add to or remove another employee's files (IDOR)", async () => {
    const c = api(colleagueToken);
    expect((await c.get(`/me/claims/${claim.id}/attachments/${file.id}`)).status).toBe(404);
    expect((await c.upload(`/me/claims/${claim.id}/attachments`, jpeg())).status).toBe(404);
    expect((await c.del(`/me/claims/${claim.id}/attachments/${file.id}`)).status).toBe(404);
  });

  it('Finance and another organization cannot open it', async () => {
    expect((await api(finance).get(`/hr/claims/${claim.id}/attachments/${file.id}`)).status).toBe(
      403,
    );
    const theirs = await api(otherHr).get(`/hr/claims/${claim.id}/attachments/${file.id}`);
    expect([403, 404]).toContain(theirs.status);
  });

  it('no files can be added once HR has decided', async () => {
    await api(hr).post(`/hr/claims/${claim.id}/decide`, { status: 'approved' }).expect(200);
    const res = await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg());
    expect(res.status).toBe(409);
  });
});

describe('automatic deletion', () => {
  it('insurance evidence is due 90 days after the decision', async () => {
    const claim = (await newClaim(workerToken)).body;
    await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg()).expect(201);
    await api(hr).post(`/hr/claims/${claim.id}/decide`, { status: 'rejected' }).expect(200);
    const [row] = await rowsFor(claim.id);
    const days = (new Date(row.delete_after) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);
  });

  it('loan evidence is kept while the loan is owed, then due 60 days after full repayment', async () => {
    const loan = (
      await newClaim(workerToken, {
        claimType: 'loan',
        requestedAmount: '100000',
        durationMonths: 1,
      })
    ).body;
    await api(workerToken)
      .upload(`/me/claims/${loan.id}/attachments`, pdf(), 'quote.pdf')
      .expect(201);
    await api(hr).post(`/hr/claims/${loan.id}/decide`, { status: 'approved' }).expect(200);
    expect((await rowsFor(loan.id))[0].delete_after).toBeNull();
    await api(finance)
      .post(`/hr/claims/${loan.id}/payout`, { paidOn: '2026-01-05', reference: 'UTR-FAKE-9' })
      .expect(200);
    await api(hr).post(`/hr/claims/${loan.id}/repay`, { amount: '100000' }).expect(200);
    const days = (new Date((await rowsFor(loan.id))[0].delete_after) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(59.9);
    expect(days).toBeLessThanOrEqual(60);
  });

  it('the job deletes due files from storage, keeps the record, and is idempotent', async () => {
    const claim = (await newClaim(workerToken)).body;
    const file = (await api(workerToken).upload(`/me/claims/${claim.id}/attachments`, jpeg())).body;
    await sys(db, (x) =>
      x('claim_attachments')
        .where({ id: file.id })
        .update({ delete_after: new Date(Date.now() - 1000) }),
    );
    const key = (await rowsFor(claim.id))[0].storage_key;
    expect(await runAttachmentRetention({ db, storage })).toBeGreaterThanOrEqual(1);
    expect(storage.files.has(key)).toBe(false);
    const [row] = await rowsFor(claim.id);
    expect(row.deleted_at).not.toBeNull();
    expect(await runAttachmentRetention({ db, storage })).toBe(0);
    expect((await api(hr).get(`/hr/claims/${claim.id}/attachments/${file.id}`)).status).toBe(404);
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: claim.id, action: 'claim.attachment_expired' }),
    );
    expect(audit).toHaveLength(1);
  });
});
