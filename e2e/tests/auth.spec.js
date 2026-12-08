import {
  API,
  E2E,
  STAFF,
  apiToken,
  bearer,
  employeeApiToken,
  employeeLogin,
  expect,
  expectSignedIn,
  resetSignInLimits,
  staffLogin,
  test,
} from '../support/fixtures.js';

// Sign-in, sign-out, wrong passwords, lockout and role-based page access.

test('staff signs in and out', async ({ page, a11y }) => {
  await page.goto(`${STAFF}/login`);
  await a11y('staff login');
  await staffLogin(page, E2E.owner);
  await expectSignedIn(page, '/owner');
  // Check the dashboard once its data has loaded (the audit link is the last section), not the
  // loading state: the loaded page is where accessibility problems were found intermittently.
  await expect(page.getByRole('link', { name: 'open the audit log' })).toBeVisible();
  await a11y('dashboard');
  await page.getByRole('button', { name: /account menu/ }).click();
  await page.getByRole('button', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login$/);
  // The session is gone: a protected page sends the user back to sign-in.
  await page.goto(`${STAFF}/employees`);
  await expect(page).toHaveURL(/\/login$/);
});

test('a wrong password is refused without saying which part was wrong', async ({ page }) => {
  await page.goto(`${STAFF}/login`);
  await page.getByLabel('Email').fill(E2E.reception);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
  await expect(page).toHaveURL(/\/login$/);
});

test('five wrong passwords lock the account, even for the right password', async ({ request }) => {
  for (let i = 0; i < 5; i++) {
    const res = await request.post(`${API}/auth/login`, {
      data: { email: E2E.lockout, password: `wrong-${i}` },
    });
    expect(res.status()).toBe(401);
  }
  const locked = await request.post(`${API}/auth/login`, {
    data: { email: E2E.lockout, password: E2E.password },
  });
  expect(locked.status()).toBe(423);
  expect((await locked.json()).error.code).toBe('ACCOUNT_LOCKED');
});

test('an employee cannot open HR pages or call HR APIs', async ({ page, request }) => {
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/employees`);
  await expect(page.getByRole('heading', { name: 'Employees', exact: true })).toHaveCount(0);
  await page.goto(`${STAFF}/payroll`);
  await expect(page.getByRole('heading', { name: /^Payroll/ })).toHaveCount(0);

  await resetSignInLimits(); // the code cooldown would refuse a second code within a minute
  const token = await employeeApiToken(request, E2E.employeeMobile);
  for (const path of ['/hr/employees', '/payroll/runs', '/patients', '/users']) {
    const res = await request.get(`${API}${path}`, { headers: bearer(token) });
    expect(res.status(), path).toBe(403);
  }
});

test('a receptionist cannot reach payroll, HR or user management', async ({ request }) => {
  const token = await apiToken(request, E2E.reception);
  for (const path of ['/payroll/runs', '/hr/employees', '/users', '/hr/claims']) {
    const res = await request.get(`${API}${path}`, { headers: bearer(token) });
    expect(res.status(), path).toBe(403);
  }
  const allowed = await request.get(`${API}/patients`, { headers: bearer(token) });
  expect(allowed.status()).toBe(200);
});
