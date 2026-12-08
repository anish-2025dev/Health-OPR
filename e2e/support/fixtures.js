import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect } from '@playwright/test';
import Redis from 'ioredis';
import knex from 'knex';
import { E2E, STATE_FILE } from '../env.js';

export { expect, E2E };
export const STAFF = 'http://localhost:5173';
export const PATIENT = 'http://localhost:5174';
export const API = 'http://localhost:4000/api/v1';
/** Header the API requires on cookie-based calls (CSRF guard). */
export const CSRF = { 'X-Requested-With': 'healthos-web' };

/** Ids created by e2e/seed.js. */
export const seed = () => JSON.parse(readFileSync(STATE_FILE, 'utf8'));

/** Accessibility rules checked on every page a journey visits (WCAG 2.1 A and AA). */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/**
 * Critical and serious violations fail a journey, except the known issues below, which are reported
 * (scripts/qa/a11y-summary.js) until the product fixes them. Remove a rule from this list once fixed
 * so it can never come back. Moderate and minor findings are reported only.
 */
const BLOCKING = new Set(['critical', 'serious']);
// Empty since 2026-12-08: the 'color-contrast' entry (found 2026-11-23, Q1) was measured mid
// entrance animation; after the animations finish, both themes pass in every journey.
const KNOWN_ISSUES = new Set([]);

/** Clears sign-in rate-limit counters and earlier codes (throwaway E2E database and Redis only). */
export async function resetSignInLimits() {
  const redis = new Redis(E2E.redisUrl);
  await redis.flushdb();
  await redis.quit();
  const db = knex({ client: 'pg', connection: E2E.databaseUrl });
  try {
    await db.transaction(async (trx) => {
      await trx.raw("select set_config('app.rls_bypass', 'on', true)");
      await trx('otp_challenges').del();
      await trx('patient_account_otps').del();
    });
  } finally {
    await db.destroy();
  }
}

export const test = base.extend({
  // Sign-in limits (per IP in Redis; codes per number and a resend cooldown in the database) would
  // otherwise make journeys block each other, because they all sign in from localhost with the same
  // fictional people. Each test starts with fresh counters and no earlier codes, in the throwaway E2E
  // database only. The limits themselves are covered by the API integration tests.
  freshRateLimits: [
    // Playwright fixtures must destructure their dependencies, even when there are none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await resetSignInLimits();
      await use();
    },
    { auto: true },
  ],

  /** `await a11y('page name')` runs axe on the current page. */
  a11y: async ({ page }, use, testInfo) => {
    await use(async (name) => {
      // Measure what a reader sees: entrance animations fade text in from transparent, and axe
      // run mid-fade reports colours the page never settles on. Infinite animations are skipped.
      await page.evaluate(() =>
        Promise.all(
          globalThis.document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {})),
        ),
      );
      const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      const summary = violations.map((v) => ({
        page: name,
        url: page.url(),
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
      }));
      if (summary.length > 0) {
        await testInfo.attach(`a11y-${name}`, {
          body: JSON.stringify(summary, null, 2),
          contentType: 'application/json',
        });
        for (const v of summary)
          testInfo.annotations.push({
            type: `a11y-${v.impact}`,
            description: `${name}: ${v.id} (${v.nodes}) ${v.help}`,
          });
      }
      const blocking = summary.filter((v) => BLOCKING.has(v.impact) && !KNOWN_ISSUES.has(v.id));
      expect(blocking, `Blocking accessibility violations on ${name}`).toEqual([]);
    });
  },
});

export async function staffLogin(page, email, password = E2E.password) {
  await page.goto(`${STAFF}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

/** The staging code panel shows the 6-digit code instead of an SMS (sample numbers only). */
export async function stagingCode(page) {
  const panel = page.getByText(/No SMS is sent here/);
  await expect(panel).toBeVisible();
  return (await panel.textContent()).match(/(\d{6})/)[1];
}

export async function employeeLogin(page, mobile, company = E2E.org) {
  await page.goto(`${STAFF}/employee-login`);
  await page.getByLabel('Company code').fill(company);
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(await stagingCode(page));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/employee-login/);
}

export async function patientLogin(page, mobile) {
  await page.goto(PATIENT);
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(await stagingCode(page));
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
}

/** Signs in through the API (no browser) and returns a bearer token, for direct API checks. */
export async function apiToken(request, email, password = E2E.password) {
  const res = await request.post(`${API}/auth/login`, { data: { email, password } });
  expect(res.status(), `login ${email}`).toBe(200);
  return (await res.json()).accessToken;
}

export async function employeeApiToken(request, mobile, company = E2E.org) {
  const sent = await request.post(`${API}/auth/employee/request-otp`, {
    data: { company, mobile },
  });
  expect(sent.status()).toBe(202);
  const { demoCode: code } = await sent.json();
  const res = await request.post(`${API}/auth/employee/verify-otp`, {
    data: { company, mobile, code },
  });
  expect(res.status()).toBe(200);
  return (await res.json()).accessToken;
}

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** A date `days` from today in India (YYYY-MM-DD), the clinics' timezone. */
export function istDate(days = 0) {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

/** Selects the first option of a <select> whose text contains `text` (labels often add details). */
export async function selectByText(select, text) {
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value');
  await select.selectOption(value);
}

/**
 * Signed in to the staff app: the account menu is shown and the page is the role's home page
 * (the owner lands on /owner, other roles on their own work page; see homePath in navigation.js).
 */
export async function expectSignedIn(page, home) {
  await expect(page.getByRole('button', { name: /account menu/ })).toBeVisible();
  if (!home) throw new Error('expectSignedIn needs the page the role lands on');
  await expect(page).toHaveURL(new RegExp(`${home}$`));
}
