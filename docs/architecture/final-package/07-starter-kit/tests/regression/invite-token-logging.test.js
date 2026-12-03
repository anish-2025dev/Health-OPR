// Phase 0a regression test for V-04: invite tokens must never reach the logs.
// Expected to FAIL on main f4c738e (GET /auth/invite/:token puts the token in the logged path).
// Adapt: setupTestApp() builds its own logger; this test injects a capturing pino destination.
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';

describe('V-04 invite token logging', () => {
  it('does not write the token to request logs', async () => {
    const lines = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    // APP_ENV 'development' so pino-http auto-logging is on (it is off in 'test').
    const config = loadConfig({ APP_ENV: 'development', APP_SECRET_KEY: 'x'.repeat(48) });
    const logger = pino({ level: 'info' }, sink);
    const app = createApp({ config, logger, checks: {} }); // health-only router: no db needed
    const token = 'A'.repeat(43);
    await request(app).get(`/api/v1/auth/invite/${token}`);
    expect(lines.join('\n')).not.toContain(token);
  });
});
