import {
  E2E,
  STAFF,
  employeeLogin,
  expect,
  istDate,
  selectByText,
  staffLogin,
  test,
} from '../support/fixtures.js';

// Workforce journeys between an employee (Esha) and her reporting manager (Mohan): leave approval by
// the manager, a task that needs review, and an important message with read receipts.
test.describe.configure({ mode: 'serial' });

/** A Monday about three weeks ahead (never a weekly off, far from notice limits). */
function nextMondayAfter(days) {
  for (let d = days; d < days + 7; d++) {
    const date = istDate(d);
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === 1) return date;
  }
  throw new Error('unreachable');
}
const leaveDay = nextMondayAfter(21);

test('employee applies for a day of casual leave', async ({ page, a11y }) => {
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-leave`);
  await page.getByRole('button', { name: 'Apply for leave' }).click();
  await a11y('apply for leave');
  await selectByText(page.getByLabel('Leave type'), 'Casual Leave');
  await page.getByLabel('From', { exact: true }).fill(leaveDay);
  await page.getByLabel('To', { exact: true }).fill(leaveDay);
  await page.getByLabel('Reason').fill('Family function');
  await page.getByRole('button', { name: /^(Apply|Send|Submit)/ }).click();
  await expect(page.getByText('Family function')).toBeVisible();
  await expect(page.getByText(/pending/i).first()).toBeVisible();
});

test('the reporting manager approves it; the employee sees it approved', async ({
  page,
  browser,
  a11y,
}) => {
  await staffLogin(page, E2E.manager);
  await page.goto(`${STAFF}/leave`);
  await a11y('leave approvals');
  const request = page.getByRole('listitem').filter({ hasText: 'Family function' });
  await expect(request).toContainText('Esha Employee');
  await request.getByRole('button', { name: 'Approve' }).click();
  await expect(request).toHaveCount(0); // gone from the pending list
  await page.getByLabel('Status').selectOption('approved');
  await expect(page.getByRole('listitem').filter({ hasText: 'Family function' })).toBeVisible();

  const employee = await browser.newPage();
  await employeeLogin(employee, E2E.employeeMobile);
  await employee.goto(`${STAFF}/my-leave`);
  await expect(employee.getByText(/approved/i).first()).toBeVisible();
  await employee.close();
});

test('manager assigns a task that needs review', async ({ page, a11y }) => {
  await staffLogin(page, E2E.manager);
  await page.goto(`${STAFF}/tasks`);
  await page.getByRole('button', { name: 'Assign a task' }).click();
  await a11y('assign task');
  await page.getByLabel('Title').fill('Update the patient leaflet stock');
  await page.getByLabel('Description and instructions').fill('Count leaflets and reorder.');
  await selectByText(page.getByLabel('Assign to'), 'Esha Employee');
  await page.getByText('Needs my review when done').click();
  await page.getByRole('button', { name: /^(Assign|Create|Save)/ }).click();
  await expect(page.getByText('Update the patient leaflet stock')).toBeVisible();
});

test('employee works the task and sends it for review; the manager approves', async ({
  page,
  browser,
}) => {
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-tasks`);
  await page.getByText('Update the patient leaflet stock').click();
  await page.getByRole('button', { name: 'Start' }).click();
  // Wait until the task is in progress: when the Start request finishes it closes any open
  // completion form, so clicking "Send for review" before then loses the form (CI race).
  await expect(page.getByRole('button', { name: 'Put on hold' })).toBeVisible();
  await page.getByRole('button', { name: 'Send for review' }).click();
  await page.getByLabel('Completion notes (optional)').fill('Counted 40; reordered 200.');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Update the patient leaflet stock' }),
  ).toContainText(/in review/i);

  const manager = await browser.newPage();
  await staffLogin(manager, E2E.manager);
  await manager.goto(`${STAFF}/tasks`);
  await manager.getByText('Update the patient leaflet stock').click();
  await manager.getByRole('button', { name: /^Approve/ }).click();
  await expect(
    manager.locator(':is(tr, li)', { hasText: 'Update the patient leaflet stock' }).first(),
  ).toContainText(/completed/i);
  await manager.close();
});

test('HR sends an important message; the employee reads it; HR sees who read it', async ({
  page,
  browser,
  a11y,
}) => {
  await staffLogin(page, E2E.hr);
  await page.goto(`${STAFF}/messages`);
  await a11y('send message');
  await page.getByLabel('Title').fill('Fire drill on Friday');
  await page
    .getByLabel('Message', { exact: true })
    .fill('Please gather at the assembly point at 11:00.');
  await page.getByLabel('Priority').selectOption('important');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Fire drill on Friday')).toBeVisible();

  const employee = await browser.newPage();
  await employeeLogin(employee, E2E.employeeMobile);
  await employee.goto(`${STAFF}/my-messages`);
  await employee.getByText('Fire drill on Friday').click();
  await expect(employee.getByText('Please gather at the assembly point at 11:00.')).toBeVisible();
  await employee.close();

  await page.reload();
  const sent = page.getByRole('listitem').filter({ hasText: 'Fire drill on Friday' });
  await expect(sent).toContainText(/1 (of \d+ )?read|read by 1/i);
});
