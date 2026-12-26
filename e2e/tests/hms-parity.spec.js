import { E2E, STAFF, expect, staffLogin, test } from '../support/fixtures.js';

// HTML-parity HMS smoke checks (IPD KPIs, Billing KPIs, TPA & Insurance, Settings, Roadmap).
test.describe.configure({ mode: 'serial' });

test('owner sees patient journey flow, hospital settings, and in-app roadmap', async ({
  page,
  a11y,
}) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/clinic`);
  await expect(page.getByText('TPA & Claims')).toBeVisible();
  await a11y('clinic today journey');

  await page.goto(`${STAFF}/settings/hospital`);
  await expect(page.getByRole('heading', { level: 1, name: 'Hospital settings' })).toBeVisible();
  await expect(page.getByText('Production readiness checklist')).toBeVisible();
  await a11y('hospital settings');

  await page.goto(`${STAFF}/roadmap`);
  await expect(page.getByRole('heading', { level: 1, name: 'Features & roadmap' })).toBeVisible();
  await expect(page.getByText('Core workflows')).toBeVisible();
  await a11y('roadmap');
});

test('admissions and billing pages show KPI summary tiles', async ({ page, a11y }) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/admissions`);
  await expect(page.getByText('Total beds')).toBeVisible();
  await expect(page.getByText('Available')).toBeVisible();
  await a11y('admissions kpis');

  await page.goto(`${STAFF}/billing`);
  await expect(page.getByRole('heading', { level: 1, name: 'Billing & payments' })).toBeVisible();
  await expect(page.getByText('Open drafts')).toBeVisible();
  await a11y('billing kpis');
});

test('clinic manager opens TPA & insurance claims worklist', async ({ page, a11y }) => {
  await staffLogin(page, E2E.owner);
  await page.goto(`${STAFF}/insurance`);
  await expect(page.getByRole('heading', { level: 1, name: 'TPA & insurance' })).toBeVisible();
  await expect(page.getByText('Claims worklist')).toBeVisible();
  await a11y('insurance worklist');
});
