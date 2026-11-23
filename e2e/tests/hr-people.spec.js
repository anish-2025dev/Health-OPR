import { readFile } from 'node:fs/promises';
import { E2E, STAFF, expect, staffLogin, test } from '../support/fixtures.js';

// Employees: HR adds one by hand and uploads others with the downloadable template. Fictional people.

test('HR adds an employee by hand', async ({ page, a11y }) => {
  await staffLogin(page, E2E.hr);
  await page.goto(`${STAFF}/employees/new`);
  await a11y('add employee');
  await page.getByLabel('Full name').fill('Kiran Kumar');
  await page.getByLabel('Mobile').fill('9000000111');
  await page.getByLabel('Branch').selectOption({ label: 'Main' });
  await page.getByLabel('Department').selectOption({ label: 'Front Office' });
  await page.getByLabel('Joining date').fill('2025-06-01');
  await page.getByRole('button', { name: 'Create employee' }).click();
  await expect(page.getByRole('heading', { name: 'Kiran Kumar' })).toBeVisible();
  await expect(page.getByText(/EMP-\d{4}/).first()).toBeVisible();

  // The mobile number is unique within the hospital.
  await page.goto(`${STAFF}/employees/new`);
  await page.getByLabel('Full name').fill('Kiran Duplicate');
  await page.getByLabel('Mobile').fill('9000000111');
  await page.getByLabel('Branch').selectOption({ label: 'Main' });
  await page.getByLabel('Joining date').fill('2025-06-01');
  await page.getByRole('button', { name: 'Create employee' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /mobile/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kiran Duplicate' })).toHaveCount(0);
});

test('HR uploads employees with the template file', async ({ page, a11y }) => {
  await staffLogin(page, E2E.hr);
  await page.goto(`${STAFF}/employees/import`);
  await a11y('import employees');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download template (CSV, opens in Excel)' }).click();
  const template = await readFile(await (await download).path());

  await page.locator('input[type=file]').setInputFiles({
    name: 'employees.csv',
    mimeType: 'text/csv',
    buffer: template,
  });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('All rows look correct. Click Import to add them.')).toBeVisible();
  await page.getByRole('button', { name: 'Import 2 employees' }).click();
  await expect(page.getByText('2 employees added')).toBeVisible();

  await page.goto(`${STAFF}/employees`);
  await expect(page.getByRole('link', { name: 'Example Manager' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Example Nurse' })).toBeVisible();
});
