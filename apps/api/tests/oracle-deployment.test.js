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

  it('the settings template holds no secret values', () => {
    const lines = read('.env.example')
      .split('\n')
      .filter((l) => /^[A-Z0-9_]+=/.test(l));
    const secretNames = /(SECRET|PASSWORD|TOKEN|KEY_ID|AUTH_KEY|ACCESS_KEY)/;
    for (const line of lines) {
      const [name, value] = [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)];
      if (secretNames.test(name)) expect(value, name).toBe('');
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
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(ignored.trim().split('\n')).toHaveLength(3);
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
