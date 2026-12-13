import { E2E, STAFF, expect, expectSignedIn, staffLogin, test } from '../support/fixtures.js';

// Owner creates a staff login with a role; the new user must replace the temporary password.
test('owner adds a nurse, who must set their own password at first sign-in', async ({
  page,
  a11y,
}) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/users`);
  await a11y('users');
  await page.getByRole('button', { name: 'Add user' }).click();
  await page.getByLabel('Full name').fill('Nalini Nurse');
  await page.getByLabel('Work email').fill('nurse@e2e.test');
  await page.getByLabel('Role').selectOption('nurse');
  await page.getByRole('button', { name: 'Create user' }).click();

  const secret = page.getByText('Temporary password for Nalini Nurse').locator('..');
  await expect(secret).toBeVisible();
  const temporary = (await secret.locator('code').textContent()).trim();
  expect(temporary.length).toBeGreaterThanOrEqual(10);
  await expect(page.getByRole('row', { name: /Nalini Nurse/ })).toContainText('Nurse');

  // Sign out and in as the nurse with the temporary password.
  await page.context().clearCookies();
  await staffLogin(page, 'nurse@e2e.test', temporary);
  await expect(page.getByRole('heading', { name: 'Set your own password' })).toBeVisible();
  await a11y('change password');
  await page.getByLabel('Current password').fill(temporary);
  await page.getByLabel('New password', { exact: true }).fill('Nurse-only-Passw0rd!');
  await page.getByLabel('Confirm new password').fill('Nurse-only-Passw0rd!');
  await page.getByRole('button', { name: 'Change password' }).click();
  // A nurse's first page: the nursing station is switched off in this fictional hospital (decision
  // D1), so the first page the nurse can open is reception (`homePath` in navigation.js).
  await expectSignedIn(page, '/reception');

  // A nurse has no access to user management.
  await page.goto(`${STAFF}/users`);
  await expect(page.getByRole('heading', { name: 'Users & roles' })).toHaveCount(0);
});
