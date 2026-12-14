import { E2E, STAFF, stagingCode, employeeLogin, expect, test } from '../support/fixtures.js';

/**
 * Before 07:00 (more than 2 hours before the 09:00 shift; CI runs at any hour) the app first asks
 * whether to check in this early (owner decision 2026-12-14). The employee means it, so the test
 * says yes. Playwright would otherwise dismiss the question and nothing would happen.
 */
function answerEarlyCheckIn(page) {
  page.on('dialog', async (dialog) => {
    expect(dialog.message()).toMatch(/^Your shift starts at \d{2}:\d{2}\. Check in anyway\?/);
    await dialog.accept();
  });
}

// Attendance (owner decision): the phone must be inside the branch radius AND the employee must enter
// the code sent to their own mobile. Browser geolocation is simulated; the branch point is fictional.

test('outside the branch radius, attendance is refused and no code is sent', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  // About 2 km north of the branch.
  await context.setGeolocation({
    latitude: E2E.branchLocation.latitude + 0.018,
    longitude: E2E.branchLocation.longitude,
    accuracy: 10,
  });
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-attendance`);
  answerEarlyCheckIn(page);
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(
    page.getByText('You are not at your branch. Attendance can only be marked at the clinic.'),
  ).toBeVisible();
  await expect(page.getByLabel('6-digit code')).toHaveCount(0);
});

test('inside the branch radius, the employee checks in with the code', async ({
  page,
  context,
  a11y,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ ...E2E.branchLocation, accuracy: 10 });
  await employeeLogin(page, E2E.employeeMobile);
  await page.goto(`${STAFF}/my-attendance`);
  answerEarlyCheckIn(page);
  await a11y('my attendance');
  await page.getByRole('button', { name: 'Check in' }).click();
  await page.getByLabel('6-digit code').fill(await stagingCode(page));
  await page.getByRole('button', { name: 'Confirm check in' }).click();
  await expect(page.getByText(/Checked in at \d{2}:\d{2}/)).toBeVisible();
});
