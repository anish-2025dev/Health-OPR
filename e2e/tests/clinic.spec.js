import {
  API,
  E2E,
  STAFF,
  apiToken,
  bearer,
  expect,
  istDate,
  seed,
  staffLogin,
  test,
} from '../support/fixtures.js';

// Clinic side (Suntek-OPR): reception registration with the duplicate check, booking, walk-ins, the
// doctor's queue and the name-free tracking pages. Fictional patients only.
test.describe.configure({ mode: 'serial' });

async function register(page, { name, phone, dob }) {
  await page.goto(`${STAFF}/patients/new`);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Date of birth').fill(dob);
  await page.getByLabel('Phone number').fill(phone);
  await page.getByText('Patient has read and acknowledged the privacy notice (required)').click();
  await page.getByRole('button', { name: 'Register patient' }).click();
}

async function pickPatient(page, name) {
  await page.getByLabel('Find patient').fill(name);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

test('reception registers a patient; a similar name and birth date is flagged, never merged', async ({
  page,
  a11y,
}) => {
  await staffLogin(page, E2E.reception);
  await page.goto(`${STAFF}/patients/new`);
  await a11y('register patient');
  await register(page, { name: 'Ravi Kumar', phone: '9000000401', dob: '1990-08-15' });
  await expect(page.getByRole('heading', { name: 'Ravi Kumar' })).toBeVisible();
  await a11y('patient profile');

  // Same person written differently, on another phone: reception is warned before saving.
  await register(page, { name: 'kumar RAVI', phone: '9000000402', dob: '1990-08-15' });
  await expect(page.getByText('This person may already be registered:')).toBeVisible();
  await expect(page.getByRole('link', { name: /Ravi Kumar/ })).toBeVisible();
  // A different person who shares the name: register anyway; the pair is listed for review.
  await page.getByRole('button', { name: 'Not the same person — register anyway' }).click();
  await expect(page.getByRole('heading', { name: /kumar RAVI|Kumar Ravi/i })).toBeVisible();

  await register(page, { name: 'Sita Devi', phone: '9000000403', dob: '1978-01-20' });
  await expect(page.getByRole('heading', { name: 'Sita Devi' })).toBeVisible();
});

test('reception books tomorrow and adds two walk-ins today, each with a token', async ({
  page,
  a11y,
}) => {
  await staffLogin(page, E2E.reception);
  await page.goto(`${STAFF}/reception`);
  await a11y('reception');

  await page.getByLabel('Date').fill(istDate(1));
  await pickPatient(page, 'Ravi Kumar');
  await page
    .getByRole('button', { name: /^\d{2}:\d{2}$/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Book appointment' }).click();
  await expect(page.getByText(/Token \d+ for Ravi Kumar at/)).toBeVisible();

  await page.getByLabel('Date').fill(istDate(0));
  for (const name of ['Ravi Kumar', 'Sita Devi']) {
    await pickPatient(page, name);
    await page.getByRole('button', { name: 'Add walk-in to queue' }).click();
    await expect(page.getByText(new RegExp(`Token \\d+ for ${name}`))).toBeVisible();
  }
  const queue = page.getByRole('row', { name: /Sita Devi/ });
  await expect(queue).toContainText('Walk-in');
});

test('the doctor calls the next patient, consults and finishes', async ({ page, a11y }) => {
  await staffLogin(page, E2E.doctor);
  await page.goto(`${STAFF}/reception`);
  await expect(page.getByRole('heading', { name: /Queue · Dr. Asha Doctor/ })).toBeVisible();
  await a11y('doctor queue');

  await page.getByRole('button', { name: 'Call next' }).click();
  const first = page.getByRole('row', { name: /Ravi Kumar/ }).filter({ hasText: 'Walk-in' });
  await expect(first.getByRole('button', { name: 'Start' })).toBeVisible();
  await first.getByRole('button', { name: 'Start' }).click();
  await first.getByRole('button', { name: 'Done' }).click();
  await expect(first.getByRole('button', { name: 'Done' })).toHaveCount(0);
});

test('tracking link and waiting-room display show tokens, never names', async ({
  page,
  request,
  a11y,
}) => {
  const { doctorId } = seed();
  const token = await apiToken(request, E2E.reception);
  const res = await request.get(`${API}/queue?doctorId=${doctorId}`, { headers: bearer(token) });
  expect(res.status()).toBe(200);
  const board = await res.json();
  const waiting = board.entries.find((e) => e.patient.fullName === 'Sita Devi');
  expect(waiting.trackingCode).toMatch(/^[\w-]{12,}$/);

  // No sign-in: anyone with the link sees only token, position and wait.
  await page.context().clearCookies();
  await page.goto(`${STAFF}/track/${waiting.trackingCode}`);
  await expect(page.getByText('Your token')).toBeVisible();
  await expect(page.getByText(String(waiting.token)).first()).toBeVisible();
  await a11y('tracking link');
  const tracking = await page.locator('body').innerText();
  for (const name of ['Sita', 'Ravi', 'Kumar', 'Devi']) expect(tracking).not.toContain(name);

  await staffLogin(page, E2E.reception);
  await page.goto(`${STAFF}/queue-display/${doctorId}`);
  await expect(page.getByText('Now serving').first()).toBeVisible();
  await a11y('queue display');
  const display = await page.locator('body').innerText();
  for (const name of ['Sita', 'Ravi', 'Kumar', 'Devi']) expect(display).not.toContain(name);

  // Unknown codes reveal nothing.
  const unknown = await request.get(`${API}/public/track/not-a-real-code-000`);
  expect(unknown.status()).toBe(404);
});

// Owner request 2026-12-12: reception prints the clinic QR code, so patients register on the patient
// website without typing the hospital code. The menu must lead a receptionist to it.
test('reception opens the clinic QR page from the menu', async ({ page, a11y }) => {
  await staffLogin(page, E2E.reception);
  await page.goto(`${STAFF}/reception`);
  await page.getByRole('link', { name: 'Patient privacy' }).click();
  await page.getByRole('tab', { name: 'Clinic QR page' }).click();
  await expect(page.getByRole('img', { name: /^QR code for .*\/clinic\// })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download QR image' })).toBeVisible();
  // Reception sees the QR code and family links, not the privacy settings.
  await expect(page.getByRole('tab')).toHaveText(['Family links to authorize', 'Clinic QR page']);
  await a11y('clinic QR page');
});
