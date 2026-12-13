/**
 * Settings shared by the E2E seed and the servers Playwright starts. Fictional data only: the
 * organization, logins and phone numbers below exist only in the throwaway `healthos_e2e_test`
 * database, which is dropped and recreated on every run.
 */
const base = new URL(
  process.env.DATABASE_URL ?? 'postgres://healthos_app:change-me-dev-only@localhost:5432/healthos',
);
base.pathname = '/healthos_e2e_test';

export const E2E = {
  databaseUrl: base.toString(),
  redisUrl: process.env.E2E_REDIS_URL ?? 'redis://localhost:6379/3',
  org: 'e2e-clinic',
  // A throwaway password for throwaway logins in a throwaway database (not a real credential).
  password: 'E2e-only-Passw0rd!',
  owner: 'owner@e2e.test',
  hr: 'hr@e2e.test',
  reception: 'reception@e2e.test',
  doctor: 'doctor@e2e.test',
  payroll: 'payroll@e2e.test',
  manager: 'manager@e2e.test',
  // Used only by the lockout journey (it ends up locked).
  lockout: 'lockout@e2e.test',
  // Platform console (Suntek operator) login.
  platformAdmin: 'platform@e2e.test',
  // A second hospital: cross-tenant checks, and Suntek-HRS suspended there (read-only checks).
  otherOrg: 'e2e-other',
  otherOwner: 'owner@other.e2e.test',
  // Hospital A's branch location (fictional point); the geofence radius is 100 m.
  branchLocation: { latitude: 12.9716, longitude: 77.5946 },
  // Demo-range numbers (+91 90000 00xxx): with SMS_DEMO_CODES the code is shown on screen.
  employeeMobile: '9000000101',
  managerMobile: '9000000102',
  doctorMobile: '9000000103',
  patientMobile: '9000000201',
  familyPatientMobile: '9000000202',
};

export const apiEnv = {
  APP_ENV: 'development',
  PORT: '4000',
  DATABASE_URL: E2E.databaseUrl,
  REDIS_URL: E2E.redisUrl,
  APP_SECRET_KEY: 'e2e-only-secret-key-that-is-long-enough-0001',
  SMS_PROVIDER: 'console',
  SMS_DEMO_CODES: 'true',
  DEMO_HOSPITAL_CODE: E2E.org,
  PATIENT_SITE_URL: 'http://localhost:5174',
  LOG_LEVEL: 'warn',
  STORAGE_PROVIDER: 'local',
  LOCAL_STORAGE_DIR: 'e2e/.uploads',
};

/** Ids created by e2e/seed.js, read by the specs (written to e2e/.state/seed.json, git-ignored). */
export const STATE_FILE = new URL('./.state/seed.json', import.meta.url);
