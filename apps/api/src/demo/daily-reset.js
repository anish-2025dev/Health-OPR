/**
 * DEMO2 ONLY (branch `demo2`, never merged into main): every night at 03:00 IST the demo database is
 * wiped and seeded again with fresh fictional data, so each client sees a clean demo with recent dates.
 *
 * Because this deletes a whole database, it refuses to run unless ALL of these hold:
 *  - DEMO_RESET_DAILY=true and DEMO_HOSPITAL_CODE is set;
 *  - DEMO_DATABASE_NAME equals the name of the connected database;
 *  - the database is either empty, or holds the demo hospital and only organizations created after
 *    it (i.e. by visitors during today's demo). Any older organization means real data: refuse.
 *
 * Render's free plan sleeps when idle, so the check runs at startup (before the API takes requests)
 * and every 15 minutes while awake. Several instances are serialized with an advisory lock.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import knex from 'knex';
import knexConfig from '../../knexfile.js';
import { withSystem } from '../core/db.js';
import { pauseBackgroundJobs } from '../core/jobs.js';

const RESET_HOUR_IST = 3;
/** platform_audit_logs action written by scripts/seed-sample.js as its very last step. */
export const DEMO_SEED_COMPLETED = 'seed.completed';
/** The same record's name before 2026-12-03 (still recognised, to find the earlier hospital code). */
const LEGACY_SEED_COMPLETED = 'demo.seed_completed';
/**
 * Version of the demo data. Raise it whenever the seed changes: at the next start (deploy) the
 * demo reloads itself instead of keeping yesterday's data until 03:00 IST.
 */
export const DEMO_SEED_VERSION = '2026-12-26-html-parity-completion';
const IST_OFFSET_MS = 330 * 60 * 1000;
const LOCK_KEY = 72_031_103; // any constant; only this job uses it
const scriptsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts');

/** The most recent 03:00 IST at or before `now` (a Date). */
export function lastResetBoundary(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const boundary = Date.UTC(
    ist.getUTCFullYear(),
    ist.getUTCMonth(),
    ist.getUTCDate(),
    RESET_HOUR_IST,
  );
  const atOrBefore = boundary <= ist.getTime() ? boundary : boundary - 24 * 60 * 60 * 1000;
  return new Date(atOrBefore - IST_OFFSET_MS);
}

/**
 * Decides what to do with the database. Pure, so the safety rules are unit-tested.
 * @returns {{ action: 'seed' | 'reset' | 'none' | 'refuse', reason: string }}
 */
export function decide({
  config,
  databaseName,
  organizations,
  seedComplete = true,
  seededCodes = [],
  now = new Date(),
}) {
  if (!config.DEMO_RESET_DAILY) return { action: 'none', reason: 'DEMO_RESET_DAILY is off' };
  if (!config.DEMO_HOSPITAL_CODE)
    return { action: 'refuse', reason: 'DEMO_HOSPITAL_CODE is not set' };
  if (!config.DEMO_DATABASE_NAME || config.DEMO_DATABASE_NAME !== databaseName) {
    return { action: 'refuse', reason: 'DEMO_DATABASE_NAME does not match the connected database' };
  }
  if (organizations.length === 0) return { action: 'seed', reason: 'empty database' };

  // The demo hospital under its current code, or one the seed script created under an earlier code
  // (seededCodes: slugs from its completion records, which a real database never has).
  const demo =
    organizations.find((o) => o.slug === config.DEMO_HOSPITAL_CODE) ??
    organizations.find((o) => seededCodes.includes(o.slug));
  if (!demo) {
    return { action: 'refuse', reason: 'organizations exist but the demo hospital does not' };
  }
  const demoCreated = new Date(demo.created_at).getTime();
  const older = organizations.filter(
    (o) => o !== demo && new Date(o.created_at).getTime() < demoCreated,
  );
  if (older.length > 0) {
    return { action: 'refuse', reason: 'organizations older than the demo hospital exist' };
  }
  if (demo.slug !== config.DEMO_HOSPITAL_CODE) {
    return { action: 'reset', reason: 'the demo hospital code changed' };
  }
  // A seed that stopped part-way leaves the demo without some logins and data (e.g. no platform
  // console login, which showed as a 401 on /platform): start again instead of waiting a day.
  if (!seedComplete) {
    return { action: 'reset', reason: 'the last demo seed did not finish or is an older version' };
  }
  if (demoCreated >= lastResetBoundary(now).getTime()) {
    return { action: 'none', reason: 'already reset since the last 03:00 IST' };
  }
  return { action: 'reset', reason: 'last reset was before 03:00 IST today' };
}

/**
 * Runs a script in a worker thread of this process (the API never starts other programs: Semgrep
 * rule no-child-process-in-api). The worker's heap is capped: the demo shares its server with the
 * API, and an out-of-memory error ends only the worker, never the API. The script's own
 * process.exit(n) or process.exitCode ends the worker with that code.
 */
function runScript(name, args, env, logger, { okCodes = [0] } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(scriptsDir, name), {
      argv: args,
      env,
      stdout: true, // the seed's progress report is not needed in the API log
      resourceLimits: { maxOldGenerationSizeMb: 200 },
    });
    worker.stdout.resume();
    worker.on('error', reject);
    worker.on('exit', (code) => {
      if (okCodes.includes(code)) resolve(code);
      else reject(new Error(`${name} exited with ${code}`));
    });
  }).catch((err) => {
    logger.error({ err: err.message }, 'demo reset: seeding failed');
    throw err;
  });
}

// True while the demo database is being dropped, migrated and seeded again. The server answers API
// requests with 503 in that window (see demoMaintenance) instead of failing on missing tables.
let rebuilding = false;
export const demoRebuilding = () => rebuilding;

/**
 * Node request handler wrapper: while the demo is being rebuilt, API calls (except /api/v1/health, so
 * the host's health check passes) get 503 with a friendly message; websites still load.
 */
export function demoMaintenance(handler) {
  return (req, res) => {
    const url = req.url ?? '';
    if (rebuilding && url.startsWith('/api/') && !url.startsWith('/api/v1/health')) {
      res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '60' });
      res.end(
        JSON.stringify({
          error: {
            code: 'DEMO_REFRESHING',
            message: 'Fresh sample data is being loaded. Please try again in a few minutes.',
          },
        }),
      );
      return;
    }
    handler(req, res);
  };
}

export async function runDemoReset({ db, config, logger, now = new Date() }) {
  if (!config.DEMO_RESET_DAILY) return 'none';
  // Background jobs (WhatsApp sweep, reminders, ...) are paused from the moment the tables are dropped
  // until migrations and seeding finish; otherwise they fail with "relation ... does not exist".
  let resumeJobs = null;
  return db
    .transaction(async (trx) => {
      // Transaction-level lock: released automatically, even if a step fails.
      const { rows } = await trx.raw('SELECT pg_try_advisory_xact_lock(?) AS ok', [LOCK_KEY]);
      if (!rows[0].ok) return 'busy';
      const { rows: dbRows } = await trx.raw('SELECT current_database() AS name');
      const hasOrgTable = (
        await trx.raw("SELECT to_regclass('public.organizations') IS NOT NULL AS ok")
      ).rows[0].ok;
      const organizations = hasOrgTable
        ? await withSystem(trx, (t) => t('organizations').select('slug', 'created_at'))
        : [];
      const seedComplete = hasOrgTable
        ? Boolean(
            await withSystem(trx, (t) =>
              t('platform_audit_logs')
                .where({ action: DEMO_SEED_COMPLETED })
                // Data of an older seed version counts as unfinished: reload it now.
                .whereRaw("metadata->>'version' = ?", [DEMO_SEED_VERSION])
                .whereRaw("metadata->>'slug' = ?", [config.DEMO_HOSPITAL_CODE])
                .first('id'),
            ),
          )
        : false;
      const seededCodes = hasOrgTable
        ? (
            await withSystem(trx, (t) =>
              t('platform_audit_logs')
                .whereIn('action', [DEMO_SEED_COMPLETED, LEGACY_SEED_COMPLETED])
                .select(t.raw("metadata->>'slug' AS slug")),
            )
          ).map((r) => r.slug)
        : [];
      const { action, reason } = decide({
        config,
        databaseName: dbRows[0].name,
        organizations,
        seedComplete,
        seededCodes,
        now,
      });
      if (action === 'refuse') {
        logger.error({ reason }, 'demo reset REFUSED: this does not look like the demo database');
        return action;
      }
      if (action === 'none') return action;

      logger.warn({ reason, action }, 'demo reset: recreating the demo database');
      resumeJobs = pauseBackgroundJobs();
      rebuilding = true;
      if (action === 'reset') {
        await trx.raw('DROP SCHEMA public CASCADE');
        await trx.raw('CREATE SCHEMA public');
      }
      return action;
    })
    .then(async (action) => {
      if (action !== 'seed' && action !== 'reset') return action;
      // Same connection rules as `npm run db:migrate` (direct URL when DATABASE_MIGRATION_URL is set).
      const migrator = knex(knexConfig);
      try {
        await migrator.migrate.latest();
      } finally {
        await migrator.destroy();
      }
      // The demo hospital, straight from the seed script (one worker thread, not bootstrap.js plus
      // its own child). Exit code 2 means "seeded, with warnings": the demo is usable.
      const code = await runScript(
        'seed-sample.js',
        ['--slug', config.DEMO_HOSPITAL_CODE.trim().toLowerCase(), '--allow-deployed'],
        process.env,
        logger,
        { okCodes: [0, 2] },
      );
      if (code === 2) logger.warn('demo reset: seeded with warnings (see the log above)');
      logger.warn('demo reset: done, fresh fictional data loaded');
      return action;
    })
    .finally(() => {
      rebuilding = false;
      resumeJobs?.();
    });
}

/**
 * Startup check plus a check every 15 minutes while the server is awake. The server must already be
 * listening: a full reseed can take several minutes, longer than Render waits for the port.
 */
export async function startDemoResets({ db, config, logger }) {
  if (!config.DEMO_RESET_DAILY) return () => {};
  // Never start a check while the previous one is still seeding: a half-finished seed counts as
  // unfinished and would otherwise be wiped mid-run.
  let running = null;
  const check = () => {
    running ??= runDemoReset({ db, config, logger })
      .catch((err) => logger.error({ err: err.message }, 'demo reset failed'))
      .finally(() => {
        running = null;
      });
    return running;
  };
  await check();
  const timer = setInterval(check, 15 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
