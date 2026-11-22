import { expect, test } from '@playwright/test';
import { E2E } from '../env.js';

// Critical journeys across the real stack. Fictional data only (see e2e/seed.js).
const STAFF = 'http://localhost:5173';
const PATIENT = 'http://localhost:5174';

async function staffLogin(page, email) {
  await page.goto(`${STAFF}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(E2E.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

/** The demo code panel shows the 6-digit code instead of an SMS (demo numbers only). */
async function demoCode(page) {
  const panel = page.getByText(/Demo mode, so no SMS is sent/);
  await expect(panel).toBeVisible();
  return (await panel.textContent()).match(/(\d{6})/)[1];
}

test.describe.configure({ mode: 'serial' });

test('employee signs in with a code and asks for a loan', async ({ page }) => {
  await page.goto(`${STAFF}/employee-login`);
  await page.getByLabel('Company code').fill(E2E.org);
  await page.getByLabel('Mobile number').fill(E2E.employeeMobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(await demoCode(page));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/employee-login/);

  await page.goto(`${STAFF}/my-claims`);
  await page.getByRole('button', { name: 'New request' }).click();
  await page.getByLabel('Type').selectOption('loan');
  await page.getByLabel('Amount (₹)').fill('20000');
  await page.getByLabel('Duration (months)').fill('4');
  await page.getByLabel('Purpose').fill('Two-wheeler repair');
  // A fake quotation PDF (fictional bytes) uploaded with the request.
  await page.getByLabel('Bills or letters (optional)').setInputFiles({
    name: 'garage-quote.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% fictional test file\n'),
  });
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('button', { name: 'garage-quote.pdf', exact: true })).toBeVisible();
  await expect(page.getByText('Two-wheeler repair')).toBeVisible();
  await expect(page.getByText('pending').first()).toBeVisible();
});

test('HR approves the loan within the limit', async ({ page }) => {
  await staffLogin(page, E2E.hr);
  await page.goto(`${STAFF}/claims`);
  await page.getByRole('button', { name: /Esha Employee/ }).click();
  // HR can download the employee's evidence.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'garage-quote.pdf', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('garage-quote.pdf');
  await expect(page.getByLabel('Repay over (months)')).toHaveValue('4');
  await expect(page.getByText('₹5,000.00 a month from salary')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByLabel('Status').selectOption('approved');
  await expect(page.getByText('Approved, waiting for payment')).toBeVisible();
});

test('owner manages loan settings', async ({ page }) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/claims`);
  await expect(page.getByText('Loans and salary advances').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible(); // owner can change settings
});

test('patient signs in, adds the hospital and registers', async ({ page }) => {
  await page.goto(PATIENT);
  await page.getByLabel('Mobile number').fill(E2E.patientMobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(await demoCode(page));
  await page.getByRole('button', { name: 'Verify and sign in' }).click();

  await page.getByLabel('Hospital code').fill(E2E.org);
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Clinic' })).toBeVisible();

  await page.getByRole('button', { name: 'Add my profile' }).click();
  await page.getByLabel('Full name').fill('Priya Patient');
  await page.getByLabel('Date of birth').fill('1992-04-12');
  await page.getByText('I have read the privacy notice (required)').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Priya Patient')).toBeVisible();
});
