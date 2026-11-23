import { E2E, STAFF, expect, staffLogin, test } from '../support/fixtures.js';

// Platform console (Suntek operator): onboard a hospital, then its owner sets a password with the
// one-time link. Fictional hospital and owner.
test.describe.configure({ mode: 'serial' });

const hospital = {
  name: 'Onboarded Test Hospital',
  code: 'e2e-onboarded',
  owner: 'Neha Newowner',
  email: 'owner@onboarded.e2e.test',
  password: 'Onboarded-only-Passw0rd!',
};
let inviteLink;

test('platform admin onboards a hospital and gets a one-time owner link', async ({
  page,
  a11y,
}) => {
  await page.goto(`${STAFF}/platform`);
  await a11y('platform sign-in');
  await page.getByLabel('Email').fill(E2E.platformAdmin);
  await page.getByLabel('Password').fill(E2E.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hospitals', level: 1 })).toBeVisible();
  // The console shows counts only, never patient or employee records.
  await expect(page.getByRole('link', { name: 'E2E Clinic' })).toBeVisible();
  await a11y('platform hospitals');

  await page.getByRole('button', { name: 'Onboard a hospital' }).click();
  await page.getByLabel('Hospital name').fill(hospital.name);
  await page.getByLabel('Hospital code').fill(hospital.code);
  await page.getByLabel("Owner's full name").fill(hospital.owner);
  await page.getByLabel("Owner's email (their login)").fill(hospital.email);
  await page.getByRole('button', { name: 'Create hospital' }).click();

  const link = page.getByText(/\/invite\?token=/);
  await expect(link).toBeVisible();
  inviteLink = (await link.textContent()).trim();
  expect(inviteLink).toMatch(/^http:\/\/localhost:5173\/invite\?token=[\w-]{20,}$/);
  await expect(page.getByRole('row', { name: new RegExp(hospital.name) })).toContainText(
    'link not used yet',
  );
});

test('the owner sets a password with the link and is signed in; the link works once', async ({
  page,
  a11y,
}) => {
  await page.goto(inviteLink);
  await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible();
  await a11y('invite');
  await page.getByLabel('New password', { exact: true }).fill(hospital.password);
  await page.getByLabel('Repeat password').fill(hospital.password);
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.getByRole('heading', { name: /Welcome, Neha/ })).toBeVisible();

  // Used links are refused.
  await page.context().clearCookies();
  await page.goto(inviteLink);
  await expect(page.getByRole('heading', { name: 'Set your password' })).toHaveCount(0);

  // The new password works on the normal sign-in page.
  await staffLogin(page, hospital.email, hospital.password);
  await expect(page.getByRole('heading', { name: /Welcome, Neha/ })).toBeVisible();
});
