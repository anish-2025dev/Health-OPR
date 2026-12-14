import {
  E2E,
  PATIENT,
  STAFF,
  expect,
  istDate,
  patientLogin,
  staffLogin,
  test,
} from '../support/fixtures.js';

// Patient website (separate address): sign in by code, join the hospital, register, book and cancel,
// and add a family member who stays pending until staff check the relationship (ADR 0009/0010).
test.describe.configure({ mode: 'serial' });

async function openClinic(page) {
  await patientLogin(page, E2E.patientMobile);
  await page
    .getByRole('link', { name: /E2E Clinic/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'E2E Clinic' })).toBeVisible();
}

test('patient signs in, adds the hospital and registers', async ({ page, a11y }) => {
  await page.goto(PATIENT);
  await a11y('patient sign-in');
  await patientLogin(page, E2E.patientMobile);
  await page.getByLabel('Hospital code').fill(E2E.org);
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Clinic' })).toBeVisible();
  await a11y('patient clinic page');

  await page.getByRole('button', { name: 'Add my profile' }).click();
  await page.getByLabel('Full name').fill('Priya Patient');
  await page.getByLabel('Date of birth').fill('1992-04-12');
  await page.getByText('I have read the privacy notice (required)').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Priya Patient')).toBeVisible();
});

test('a family member added online waits for the hospital and cannot be booked', async ({
  page,
}) => {
  await openClinic(page);
  await page.getByRole('tab', { name: 'Family & privacy' }).click();
  await page.getByRole('button', { name: 'Add a family member' }).click();
  await page.getByLabel('Full name').fill('Anu Patient');
  await page.getByLabel('Date of birth').fill('2016-06-01');
  await page.getByText('I have read the privacy notice (required)').click();
  await page.getByRole('button', { name: 'Save' }).click();
  const anu = page.getByRole('listitem').filter({ hasText: 'Anu Patient' });
  await expect(anu).toContainText('Awaiting hospital check');

  await page.getByRole('tab', { name: 'Book' }).click();
  const forWhom = page.getByLabel('For');
  await expect(forWhom.getByRole('option', { name: /Priya Patient/ })).toHaveCount(1);
  await expect(forWhom.getByRole('option', { name: /Anu Patient/ })).toHaveCount(0);
});

test('patient books tomorrow, sees the token and cancels', async ({ page, a11y }) => {
  await openClinic(page);
  await page.getByRole('tab', { name: 'Book' }).click();
  const doctor = page.getByLabel('Doctor');
  await doctor.selectOption(
    await doctor.locator('option', { hasText: 'Dr. Asha Doctor' }).getAttribute('value'),
  );
  await page.getByLabel('Date').fill(istDate(1));
  await page.locator('.grid button').first().click();
  await a11y('patient booking');
  await page.getByRole('button', { name: /^Book / }).click();

  await page.getByRole('tab', { name: 'My appointments' }).click();
  const booking = page.getByRole('listitem').filter({ hasText: 'Priya Patient · Dr. Asha Doctor' });
  await expect(booking).toContainText(/Token \d+/);
  await expect(booking.getByRole('link', { name: 'Track live queue' })).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await booking.getByRole('button', { name: 'Cancel' }).click();
  await expect(booking).toContainText('Cancelled');
});

test('staff authorize the family member after checking; the patient sees it active', async ({
  page,
  browser,
}) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/privacy`);
  const pending = page.getByRole('listitem').filter({ hasText: 'Anu Patient' });
  await expect(pending).toBeVisible();
  // Authorizing asks first (the phone owner may then act for the patient).
  page.once('dialog', (dialog) => dialog.accept());
  await pending.getByRole('button', { name: 'Authorize' }).click();
  await expect(pending).toHaveCount(0);

  const patient = await browser.newPage();
  await openClinic(patient);
  await patient.getByRole('tab', { name: 'Family & privacy' }).click();
  await expect(patient.getByRole('listitem').filter({ hasText: 'Anu Patient' })).toContainText(
    'Active',
  );
  await patient.close();
});
