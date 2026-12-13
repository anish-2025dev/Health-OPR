import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import {
  JOB_ALERT_AFTER,
  backgroundJobsHealth,
  backgroundJobsPaused,
  createJobRunner,
  pauseBackgroundJobs,
  resetJobStates,
} from '../src/core/jobs.js';
import { dbDiagnostics } from '../src/core/middleware.js';
import { REDACT_PATHS } from '../src/core/logger.js';

const fakeLogger = () => ({ info: vi.fn(), error: vi.fn(), fatal: vi.fn() });

describe('background jobs (S-8)', () => {
  it('skips ticks while paused (database being rebuilt) and runs again after resume', async () => {
    resetJobStates();
    const logger = fakeLogger();
    const run = vi.fn(async () => {
      throw new Error('relation "whatsapp_inbound_events" does not exist');
    });
    const tick = createJobRunner({ name: 'paused_sweep', logger, run });
    const resumeA = pauseBackgroundJobs();
    const resumeB = pauseBackgroundJobs();
    await tick();
    resumeA();
    resumeA(); // calling twice does not resume the other pause
    expect(backgroundJobsPaused()).toBe(true);
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
    resumeB();
    expect(backgroundJobsPaused()).toBe(false);
    await tick();
    expect(run).toHaveBeenCalledTimes(1);
    resetJobStates();
  });

  it('logs each failure with a consecutive count, never throws, and logs recovery', async () => {
    const logger = fakeLogger();
    let fail = true;
    const tick = createJobRunner({
      name: 'sweep',
      logger,
      run: async () => {
        if (fail) throw new Error('database unavailable');
      },
    });
    await expect(tick()).resolves.toBeUndefined();
    await tick();
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(logger.error.mock.calls[1][0]).toMatchObject({ job: 'sweep', consecutiveFailures: 2 });
    fail = false;
    await tick();
    expect(logger.info).toHaveBeenCalledWith(
      { job: 'sweep', afterFailures: 2 },
      'background job recovered',
    );
    await tick();
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('raises an alert after repeated failures and reports it in readiness until it recovers', async () => {
    resetJobStates();
    const logger = fakeLogger();
    let fail = true;
    const tick = createJobRunner({
      name: 'expiry',
      logger,
      run: async () => {
        if (fail) throw new Error('provider down');
      },
    });
    for (let i = 1; i < JOB_ALERT_AFTER; i++) await tick();
    expect(logger.fatal).not.toHaveBeenCalled();
    expect(backgroundJobsHealth()).toBe('ok');
    await tick();
    expect(logger.fatal).toHaveBeenCalledWith(
      { alert: 'background_job_failing', job: 'expiry', consecutiveFailures: JOB_ALERT_AFTER },
      'ALERT: background job keeps failing',
    );
    expect(backgroundJobsHealth()).toBe('failing');
    // Not on every failure: again only after another JOB_ALERT_AFTER failures.
    await tick();
    expect(logger.fatal).toHaveBeenCalledTimes(1);
    fail = false;
    await tick();
    expect(backgroundJobsHealth()).toBe('ok');
  });
});

describe('database error diagnostics in logs (S-9)', () => {
  it('extracts SQLSTATE and identifiers from PostgreSQL errors only', () => {
    const pgErr = Object.assign(new Error('violates check constraint'), {
      code: '23514',
      severity: 'ERROR',
      constraint: 'employees_emergency_contact_phone_check',
      table: 'employees',
    });
    expect(dbDiagnostics(pgErr)).toEqual({
      sqlState: '23514',
      constraint: 'employees_emergency_contact_phone_check',
      table: 'employees',
      column: undefined,
    });
    expect(dbDiagnostics(Object.assign(new Error('x'), { code: '123456' }))).toBeUndefined();
    expect(dbDiagnostics(new Error('plain'))).toBeUndefined();
  });

  it('keeps OTP-style codes redacted while the SQLSTATE stays visible', () => {
    const lines = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(JSON.parse(chunk));
        cb();
      },
    });
    const log = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, sink);
    log.error({ err: { code: '23514' }, body: { code: '482913' }, db: { sqlState: '23514' } }, 'x');
    expect(lines[0].err.code).toBe('[REDACTED]');
    expect(lines[0].body.code).toBe('[REDACTED]');
    expect(lines[0].db.sqlState).toBe('23514');
  });
});
