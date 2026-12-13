import { readFile } from 'node:fs/promises';
import { E2E, STAFF, employeeLogin, expect, staffLogin, test } from '../support/fixtures.js';

// Payroll: the payroll manager prepares last month's run, only the owner can approve it, then the
// employee downloads the payslip. Salaries are fictional (seed); no statutory rates are involved.
test.describe.configure({ mode: 'serial' });

function lastMonth() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}
const month = lastMonth();
let runUrl;

test('payroll manager prepares last month but cannot approve it', async ({ page, a11y }) => {
  await staffLogin(page, E2E.payroll);
  await page.goto(`${STAFF}/payroll`);
  await a11y('payroll runs');
  await page.getByLabel('Month').fill(month);
  await page.getByRole('button', { name: 'Create run' }).click();
  await expect(page).toHaveURL(/\/payroll\/runs\//);
  runUrl = page.url();
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByRole('row', { name: /Esha Employee/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Mohan Manager/ })).toBeVisible();
  await a11y('payroll run');
  // Preparing and approving are separate permissions.
  await expect(page.getByRole('button', { name: 'Approve payroll' })).toHaveCount(0);
});

test('owner approves; the run is then locked', async ({ page }) => {
  await staffLogin(page, E2E.owner);
  await page.goto(runUrl);
  await page.getByRole('button', { name: 'Approve payroll' }).click();
  await page.getByRole('button', { name: 'Yes, approve' }).click();
  await expect(page.getByText(/This payroll can no longer change/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Calculate|Recalculate)$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete run' })).toHaveCount(0);
});

test('employee sees and downloads the payslip', async ({ page, a11y }) => {
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-payslips`);
  await expect(page.getByText(/Net pay/).first()).toBeVisible();
  await a11y('my payslips');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).first().click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`payslip-${month}.pdf`);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
});
