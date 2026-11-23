import {
  API,
  E2E,
  STAFF,
  apiToken,
  bearer,
  expect,
  seed,
  staffLogin,
  test,
} from '../support/fixtures.js';

// Tenant isolation and product entitlements, through the real stack. Hospital B ("Other Clinic") has
// its own patient, and its Suntek-HRS subscription is suspended (seed).

test("hospital A's owner cannot see or change hospital B's patient", async ({ page, request }) => {
  const { otherPatientId } = seed();
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/patients/${otherPatientId}`);
  await expect(page.getByRole('alert')).toBeVisible(); // the page loaded and reports "not found"
  await expect(page.getByText('Bina Other')).toHaveCount(0);

  const token = await apiToken(request, E2E.owner);
  const read = await request.get(`${API}/patients/${otherPatientId}`, { headers: bearer(token) });
  expect(read.status()).toBe(404); // not 403: the record's existence is not revealed
  const write = await request.patch(`${API}/patients/${otherPatientId}`, {
    headers: bearer(token),
    data: { fullName: 'Changed By Another Hospital' },
  });
  expect(write.status()).toBe(404);
  const search = await request.get(`${API}/patients?q=Bina`, { headers: bearer(token) });
  expect((await search.json()).data).toEqual([]);
});

test("hospital B's owner sees only hospital B", async ({ request }) => {
  const token = await apiToken(request, E2E.otherOwner);
  const patients = await (
    await request.get(`${API}/patients?status=all&limit=100`, { headers: bearer(token) })
  ).json();
  expect(patients.data.map((p) => p.fullName)).toEqual(['Bina Other']);
  const users = await (await request.get(`${API}/users`, { headers: bearer(token) })).json();
  for (const u of users.data) expect(u.email).not.toMatch(/@e2e\.test$/);
});

test('a suspended product is read-only: pages say so and changes are refused', async ({
  page,
  request,
}) => {
  await staffLogin(page, E2E.otherOwner);
  await expect(page.getByText(/is read-only/).first()).toBeVisible();

  const token = await apiToken(request, E2E.otherOwner);
  const create = await request.post(`${API}/departments`, {
    headers: bearer(token),
    data: { name: 'Should not be created' },
  });
  expect(create.status()).toBe(403);
  expect((await create.json()).error.code).toBe('PRODUCT_READ_ONLY');
  // Reading is still allowed.
  const read = await request.get(`${API}/departments`, { headers: bearer(token) });
  expect(read.status()).toBe(200);
});

test('tokens are not interchangeable between staff, patients and the platform console', async ({
  request,
}) => {
  const platform = await request.post(`${API}/platform/auth/login`, {
    data: { email: E2E.platformAdmin, password: E2E.password },
  });
  expect(platform.status()).toBe(200);
  const platformToken = (await platform.json()).accessToken;
  const asStaff = await request.get(`${API}/patients`, { headers: bearer(platformToken) });
  expect(asStaff.status()).toBe(401);

  const staffToken = await apiToken(request, E2E.owner);
  const asPlatform = await request.get(`${API}/platform/organizations`, {
    headers: bearer(staffToken),
  });
  expect(asPlatform.status()).toBe(401);
});
