import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PRODUCT_MODES } from '../products/catalog.js';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
// Load the repository-root .env for local development. Real environments inject variables directly.
dotenv.config({ path: path.resolve(here, '../../../../.env'), quiet: true });

const PLACEHOLDER_SECRETS = new Set(['', 'change-me-dev-only']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);
const INSECURE_SSLMODES = new Set(['disable', 'allow', 'prefer', 'no-verify']);

function databaseUrlIssue(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return 'must be a valid postgres:// connection string';
  }
  if (LOCAL_HOSTS.has(parsed.hostname))
    return 'must not point at a local database in staging/production';
  const sslmode = parsed.searchParams.get('sslmode');
  if (!sslmode || INSECURE_SSLMODES.has(sslmode)) {
    return 'must require TLS in staging/production (add ?sslmode=require or verify-full)';
  }
  return null;
}

const optionalUrl = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().url().optional(),
);

const schema = z
  .object({
    APP_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    // Values come from the product catalog; an unknown mode refuses to start (plan M2a).
    PRODUCT_MODE: z.enum(PRODUCT_MODES).default('all'),
    // Product subscriptions and agreements: `enforce` (default) makes unentitled products read-only;
    // `log` only logs what would be blocked (rollback switch); `off` disables the check.
    ENTITLEMENT_MODE: z.enum(['enforce', 'log', 'off']).default('enforce'),
    APP_SECRET_KEY: z.string().default(''),
    // Hosts that inject PORT are honoured; API_PORT is the local-development name.
    PORT: z.coerce.number().int().positive().optional(),
    API_PORT: z.coerce.number().int().positive().default(4000),
    FRONTEND_URL: z.string().url().default('http://localhost:5173'),
    // Independent frontend URLs for decoupled multi-surface architecture
    MGT_FRONTEND_URL: optionalUrl,
    OPS_FRONTEND_URL: optionalUrl,
    PLATFORM_CONSOLE_URL: optionalUrl,
    // Patient website (separate deployment). Used for CORS and for links sent to patients.
    // Optional: when unset, development uses localhost:5174 and deployed environments fall back to
    // FRONTEND_URL (the staff site also serves the tracking page) until the patient site is set up.
    PATIENT_SITE_URL: optionalUrl,
    PATIENT_SESSION_DAYS: z.coerce.number().int().min(1).max(180).default(30),
    ACCESS_TOKEN_EXPIRE_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_EXPIRE_DAYS: z.coerce.number().int().positive().default(14),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().default('postgres://healthos@localhost:5432/healthos'),
    // Empty = no Redis (demo only: rate limits in memory; the Oracle demo VM sets it).
    REDIS_URL: z.string().default('redis://localhost:6379/0'),
    // SMS for employee OTPs: 'msg91' in deployed environments, 'console' for local development.
    SMS_PROVIDER: z.enum(['msg91', 'console', '']).default(''),
    MSG91_AUTH_KEY: z.string().default(''),
    MSG91_OTP_TEMPLATE_ID: z.string().default(''),
    MSG91_OTP_VARIABLE: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,30}$/)
      .default('otp'),
    // Optional SMS for appointment confirmations (fallback when WhatsApp isn't allowed). A separate
    // DLT-approved MSG91 template; its variable names, in order: token, date, time, link.
    MSG91_APPOINTMENT_TEMPLATE_ID: z.string().default(''),
    MSG91_APPOINTMENT_VARIABLES: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,30}(,[A-Za-z0-9_]{1,30}){3}$/)
      .default('token,date,time,link'),
    // Optional SMS telling an employee a new in-app message is waiting (no content). Separate DLT
    // template; its two variable names, in order: organization name, link.
    MSG91_MESSAGE_ALERT_TEMPLATE_ID: z.string().default(''),
    // Optional DLT template for the 3-day subscription expiry warning (variables: org, product, date).
    MSG91_SUBSCRIPTION_EXPIRY_TEMPLATE_ID: z.string().default(''),
    MSG91_SUBSCRIPTION_EXPIRY_VARIABLES: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,30}(,[A-Za-z0-9_]{1,30}){2}$/)
      .default('org,product,date'),
    MSG91_MESSAGE_ALERT_VARIABLES: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,30},[A-Za-z0-9_]{1,30}$/)
      .default('org,link'),
    // DEMO DEPLOYMENT ONLY: show sign-in codes on screen for the demo hospital's fictional numbers
    // (+91 90000 00xxx) instead of sending SMS. Never enable for a pilot or production hospital.
    SMS_DEMO_CODES: z
      .enum(['true', 'false', ''])
      .default('')
      .transform((v) => v === 'true'),
    // The demo hospital code changed from demo2 to sunrise on 2026-12-03: an old value still set on
    // the Render service is read as the new code, so the data reloads as sunrise without a manual step.
    DEMO_HOSPITAL_CODE: z
      .string()
      .trim()
      .toLowerCase()
      .default('')
      .transform((v) => (v === 'demo2' ? 'sunrise' : v)),
    // DEMO2 DEPLOYMENT ONLY (branch demo2, never main). Show every sign-in code on screen, for any
    // number, when no real SMS provider is configured (SMS_PROVIDER=console).
    DEMO_ALL_CODES: z
      .enum(['true', 'false', ''])
      .default('')
      .transform((v) => v === 'true'),
    // DEMO2 ONLY: wipe the demo database and seed fresh fictional data every night (03:00 IST).
    // DEMO_DATABASE_NAME must equal the connected database's name, as a second safety check.
    DEMO_RESET_DAILY: z
      .enum(['true', 'false', ''])
      .default('')
      .transform((v) => v === 'true'),
    DEMO_DATABASE_NAME: z.string().trim().default(''),
    // DEMO2 ONLY: one Render service serves the API, the staff app (/) and the patient site
    // (/patient/). Its own address (RENDER_EXTERNAL_URL) becomes FRONTEND_URL, so no service
    // address has to be typed in or hardcoded (see withDemoSingleService below).
    DEMO_SERVE_WEB: z
      .enum(['true', 'false', ''])
      .default('')
      .transform((v) => v === 'true'),
    // WhatsApp Business Platform (Meta Cloud API). 'console' prints messages in development.
    // Each hospital's WhatsApp phone number ID is registered in the app (Settings → WhatsApp).
    WHATSAPP_PROVIDER: z.enum(['meta', 'console', '']).default(''),
    WHATSAPP_ACCESS_TOKEN: z.string().default(''),
    WHATSAPP_APP_SECRET: z.string().default(''), // verifies webhook signatures
    WHATSAPP_VERIFY_TOKEN: z.string().default(''), // webhook subscription handshake
    // Graph API version shown in your Meta app dashboard, e.g. v21.0. Required for 'meta'.
    WHATSAPP_GRAPH_API_VERSION: z
      .string()
      .regex(/^(v\d+\.\d+)?$/)
      .default(''),
    // Name and language of the approved template used for appointment confirmations. Its body must
    // take four parameters, in order: token, date, time, link.
    WHATSAPP_APPOINTMENT_TEMPLATE: z.string().default(''),
    WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('en'),
    // Employee sign-in codes go from ONE Suntek WhatsApp number for every organization (owner
    // decision 2026-11-21). Its phone number ID, and an approved AUTHENTICATION template whose body
    // takes the code and which has a copy-code button. Empty = codes go by SMS only.
    WHATSAPP_OTP_PHONE_NUMBER_ID: z
      .string()
      .regex(/^(\d{5,30})?$/)
      .default(''),
    WHATSAPP_OTP_TEMPLATE: z.string().default(''),
    // File storage for claim evidence (owner decision 2026-11-22: cheapest object storage, never the
    // database). 's3' = any S3-compatible service (Oracle Object Storage, Cloudflare R2, AWS S3);
    // 'local' = development only. Empty = uploads switched off.
    STORAGE_PROVIDER: z.enum(['s3', 'local', '']).default(''),
    S3_ENDPOINT: z.string().default(''),
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().default(''),
    S3_ACCESS_KEY_ID: z.string().default(''),
    S3_SECRET_ACCESS_KEY: z.string().default(''),
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false', ''])
      .default('')
      .transform((v) => v === 'true'),
    LOCAL_STORAGE_DIR: z.string().default('.uploads'),
  })
  .superRefine((env, ctx) => {
    const deployed = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
    if (!deployed) return;

    if (PLACEHOLDER_SECRETS.has(env.APP_SECRET_KEY) || env.APP_SECRET_KEY.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_SECRET_KEY'],
        message: 'must be a real secret of at least 32 characters in staging/production',
      });
    }

    const dbIssue = databaseUrlIssue(env.DATABASE_URL);
    if (dbIssue) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: dbIssue });

    if (!env.FRONTEND_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['FRONTEND_URL'],
        message: 'must be the https:// URL of the deployed web app in staging/production',
      });
    }
    if (env.MGT_FRONTEND_URL && !env.MGT_FRONTEND_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['MGT_FRONTEND_URL'],
        message:
          'must be the https:// URL of the deployed Suntek-HRS web app in staging/production',
      });
    }
    if (env.OPS_FRONTEND_URL && !env.OPS_FRONTEND_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['OPS_FRONTEND_URL'],
        message:
          'must be the https:// URL of the deployed Suntek-OPR web app in staging/production',
      });
    }
    if (env.PLATFORM_CONSOLE_URL && !env.PLATFORM_CONSOLE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PLATFORM_CONSOLE_URL'],
        message:
          'must be the https:// URL of the deployed Platform Console web app in staging/production',
      });
    }
    if (env.PATIENT_SITE_URL && !env.PATIENT_SITE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PATIENT_SITE_URL'],
        message: 'must be the https:// URL of the deployed patient website in staging/production',
      });
    }
  })
  .transform(({ PORT, ...env }) => {
    const deployed = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
    return {
      ...env,
      API_PORT: PORT ?? env.API_PORT,
      PATIENT_SITE_URL:
        env.PATIENT_SITE_URL ?? (deployed ? env.FRONTEND_URL : 'http://localhost:5174'),
      PATIENT_SITE_URL_SET: Boolean(env.PATIENT_SITE_URL),
    };
  });

/**
 * DEMO2 ONLY: with DEMO_SERVE_WEB=true the websites live on this service, so their addresses are
 * this service's own address (Render sets RENDER_EXTERNAL_URL; FRONTEND_URL is the fallback).
 */
export function withDemoSingleService(source) {
  if (source.DEMO_SERVE_WEB !== 'true') return source;
  const own = (source.RENDER_EXTERNAL_URL || source.FRONTEND_URL || '').replace(/\/$/, '');
  if (!own) return source;
  return { ...source, FRONTEND_URL: own, PATIENT_SITE_URL: `${own}/patient` };
}

export function loadConfig(source = process.env) {
  const parsed = schema.safeParse(withDemoSingleService(source));
  if (!parsed.success) {
    // Report which variables are wrong, never their values (they may be secrets).
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return Object.freeze(parsed.data);
}
