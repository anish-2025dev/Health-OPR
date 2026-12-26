import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';

// Static checks of the single-server deployment kit (deploy/oracle). CI also starts the real stack.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const kit = path.join(root, 'deploy/oracle');
const read = (file) => fs.readFileSync(path.join(kit, file), 'utf8');
const compose = read('docker-compose.yml');

// The block of one service in the compose file (from its name to the next top-level service).
function service(name) {
  const lines = compose.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  expect(start, `service ${name}`).toBeGreaterThan(-1);
  const end = lines.findIndex((l, i) => i > start && /^ {2}[a-z]/.test(l));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

describe('Oracle VM deployment kit', () => {
  it('publishes ports only from the HTTPS proxy; database and Redis stay private', () => {
    for (const name of ['db', 'redis', 'api', 'migrate']) {
      expect(service(name)).not.toMatch(/\n {4}ports:/);
    }
    expect(service('web')).toMatch(/'443:443'/);
  });

  it('connects to the database over TLS with the certificate verified', () => {
    const url = compose.match(/DATABASE_URL: (.+)/)[1];
    expect(url).toContain('@db:5432/');
    expect(url).toContain('sslmode=verify-full');
    expect(url).toContain('sslrootcert=/run/db-certs/ca.crt');
    expect(service('db')).toContain('ssl=on');
    expect(read('postgres-init/02-require-tls.sh')).toMatch(/hostnossl\s+all\s+all\s+all\s+reject/);
  });

  it('the resulting connection string passes the production configuration checks', () => {
    const config = loadConfig({
      APP_ENV: 'production',
      APP_SECRET_KEY: 'x'.repeat(64),
      FRONTEND_URL: 'https://app.example.com',
      PATIENT_SITE_URL: 'https://patient.example.com',
      DATABASE_URL:
        'postgres://healthos_app:placeholder@db:5432/healthos?sslmode=verify-full&sslrootcert=/run/db-certs/ca.crt',
    });
    expect(config.APP_ENV).toBe('production');
  });

  it('the API role is not a superuser, cannot bypass row-level security and cannot create databases', () => {
    const init = read('postgres-init/01-app-role.sh');
    expect(init).toMatch(/NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS/);
  });

  it('runs migrations once, before the API starts', () => {
    expect(service('migrate')).toContain('migrate:latest');
    expect(service('api')).toMatch(/migrate:\n\s+condition: service_completed_successfully/);
    expect(service('api')).not.toContain('migrate:latest');
  });

  it('the settings templates hold no secret values', () => {
    for (const template of ['.env.example', '.env.staging.example']) {
      const lines = read(template)
        .split('\n')
        .filter((l) => /^[A-Z0-9_]+=/.test(l));
      const secretNames = /(SECRET|PASSWORD|TOKEN|KEY_ID|AUTH_KEY|ACCESS_KEY)/;
      for (const line of lines) {
        const [name, value] = [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)];
        if (secretNames.test(name)) expect(value, `${template} ${name}`).toBe('');
      }
    }
  });

  it('keeps the real settings, certificates and backups out of git', () => {
    const ignored = execFileSync(
      'git',
      [
        'check-ignore',
        'deploy/oracle/.env',
        'deploy/oracle/secrets/db-certs/server.key',
        'deploy/oracle/backups/healthos-1.dump',
        'deploy/oracle/state/releases.log',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(ignored.trim().split('\n')).toHaveLength(4);
  });

  it('encrypts off-server backups and never prints database passwords', () => {
    const backup = read('scripts/backup.sh');
    expect(backup).toContain('age --recipient');
    expect(read('scripts/lib.sh')).toContain('PGPASSWORD="$POSTGRES_PASSWORD" exec');
    for (const file of fs.readdirSync(path.join(kit, 'scripts'))) {
      expect(read(`scripts/${file}`), file).not.toMatch(/echo .*\$\{?POSTGRES_(APP_)?PASSWORD/);
    }
  });

  it('every shell script is syntactically valid', () => {
    for (const dir of ['scripts', 'postgres-init']) {
      for (const file of fs.readdirSync(path.join(kit, dir))) {
        execFileSync('bash', ['-n', path.join(kit, dir, file)]);
      }
    }
  });
});

// Staging and production (docs/deployment/staging.md, docs/operations/release-process.md).
const settings = (template) =>
  Object.fromEntries(
    read(template)
      .split('\n')
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
const workflow = (file) => fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8');

describe('staging and production environments', () => {
  it('the staging template cannot reach real people and shows the STAGING banner', () => {
    const env = settings('.env.staging.example');
    expect(env).toMatchObject({
      DEPLOY_ENV: 'staging',
      APP_ENV: 'staging',
      SMS_DEMO_CODES: 'true',
    });
    expect(env.VITE_ENV_LABEL).toBe('STAGING');
    for (const name of ['SMS_PROVIDER', 'MSG91_AUTH_KEY', 'WHATSAPP_PROVIDER']) {
      expect(env[name], name).toBe('');
    }
  });

  it('the production template runs no demo mode and no banner', () => {
    const env = settings('.env.example');
    expect(env).toMatchObject({ DEPLOY_ENV: 'production', APP_ENV: 'production' });
    expect(env.SMS_DEMO_CODES ?? '').not.toBe('true');
    expect(env.VITE_ENV_LABEL ?? '').toBe('');
  });

  it('the scripts refuse settings that do not fit the environment', () => {
    const lib = read('scripts/lib.sh');
    expect(lib).toContain('SMS_DEMO_CODES must be off in production');
    expect(lib).toContain('DEMO_ALL_CODES must be off in production');
    expect(lib).toContain('DEMO_RESET_DAILY must be off in production');
    expect(lib).toContain('DEMO_SERVE_WEB must be off in production');
    expect(lib).toContain('SMS_PROVIDER must not be console in production');
    expect(lib).toContain('STORAGE_PROVIDER must not be local in production');
    expect(lib).toContain('MSG91_AUTH_KEY must be empty on staging');
    expect(lib).toContain('WHATSAPP_PROVIDER must be empty on staging');
    expect(lib).toMatch(/load_env\(\) \{[\s\S]*check_policy\n\}/);
    expect(read('scripts/reset-staging.sh')).toContain('only runs on staging');
  });

  it('runs exact releases: images are tagged with the deployed commit', () => {
    for (const name of ['api', 'migrate', 'web']) {
      expect(service(name)).toMatch(/image: healthos-(api|web):\$\{IMAGE_TAG:-latest\}/);
    }
    const update = read('scripts/update.sh');
    expect(update.indexOf('scripts/backup.sh')).toBeLessThan(update.indexOf('checkout'));
    expect(update).toContain('is not on main');
    expect(read('scripts/rollback.sh')).toContain('--with-database-restore');
  });

  it('a restore keeps a safety backup of the database it replaces', () => {
    const restore = read('scripts/restore.sh');
    expect(restore.indexOf('backup.sh')).toBeLessThan(restore.indexOf('recreate_database'));
    expect(restore).toContain('--yes-replace-live-database');
  });

  it('CI runs only for pull requests into main, qa and demo_for_oracle (owner, 2026-12-15)', () => {
    const trigger = workflow('ci.yml').match(/\n {2}pull_request:\n([\s\S]*?)\n\S/)[1];
    expect(trigger).toMatch(/\n {4}branches: \[main, qa, demo_for_oracle\]\n/);
  });

  it('staging deploys only from qa after every CI job; production only by hand with a tag', () => {
    const ci = workflow('ci.yml');
    const staging = ci.slice(ci.indexOf('  deploy-staging:'));
    expect(staging).toContain("github.ref == 'refs/heads/qa'");
    expect(staging).toContain("github.event_name == 'push'");
    for (const job of ['e2e', 'services', 'security', 'secrets', 'deploy-kit', 'staging-kit']) {
      expect(staging.slice(0, staging.indexOf('runs-on'))).toContain(job);
    }
    const production = workflow('deploy-production.yml');
    expect(production).toMatch(/on:\n {2}workflow_dispatch:/);
    expect(production).not.toMatch(/\n {2}(push|pull_request|schedule):/);
    expect(production).toContain('PRODUCTION_DEPLOYERS');
    expect(production).toContain('is not on main');
    expect(production).toContain('--status success');
  });

  it('remote deploys can run only the deploy scripts, with checked arguments and a pinned host key', () => {
    const remote = fs.readFileSync(path.join(root, 'scripts/ops/remote.sh'), 'utf8');
    expect(remote).toContain('update.sh | rollback.sh | health-check.sh');
    expect(remote).toContain('StrictHostKeyChecking=yes');
    expect(remote).not.toContain('StrictHostKeyChecking=no');
  });

  it('alerts never put the Telegram token on a command line', () => {
    for (const file of [
      path.join(kit, 'scripts/lib.sh'),
      path.join(root, 'scripts/ops/telegram.sh'),
      path.join(root, 'scripts/ops/incident.sh'),
    ]) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, file).toContain('-K -');
      expect(text, file).not.toMatch(/curl[^\n]*api\.telegram\.org/);
    }
  });

  it('the staging reset timer is installed on staging only', () => {
    const install = read('scripts/install-timers.sh');
    expect(install).toMatch(
      /if \[\[ "\$DEPLOY_ENV" == staging \]\]; then\n\s+timers\+=\(healthos-staging-reset.timer\)/,
    );
    expect(read('systemd/healthos-backup.service')).toContain('OnFailure=healthos-alert@');
  });
});
