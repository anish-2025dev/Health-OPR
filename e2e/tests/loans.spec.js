import { E2E, STAFF, employeeLogin, expect, staffLogin, test } from '../support/fixtures.js';

// Loans and salary advances (P5): employee request with evidence, HR approval within the owner's limit.
test.describe.configure({ mode: 'serial' });

test('employee signs in with a code and asks for a loan', async ({ page, a11y }) => {
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-claims`);
  await page.getByRole('button', { name: 'New request' }).click();
  await a11y('my-claims form');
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

test('HR approves the loan within the limit', async ({ page, a11y }) => {
  await staffLogin(page, E2E.hr);
  await page.goto(`${STAFF}/claims`);
  await page.getByRole('button', { name: /Esha Employee/ }).click();
  await a11y('claims decision');
  // HR can download the employee's evidence.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'garage-quote.pdf', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('garage-quote.pdf');
  await expect(page.getByLabel('Repay over (months)')).toHaveValue('4');
  await expect(page.getByText('₹5,000 a month from salary')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByLabel('Status').selectOption('approved');
  await expect(page.getByText('Approved, waiting for payment')).toBeVisible();
});

test('owner manages loan settings', async ({ page, a11y }) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/claims?tab=settings`);
  await expect(page.getByText('Loans and salary advances').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible(); // owner can change settings
  await a11y('claims owner settings');
});
