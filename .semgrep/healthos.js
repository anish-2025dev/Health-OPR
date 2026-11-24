// Examples for the project Semgrep rules (QA Q3). `ruleid:` lines must be reported and `ok:` lines
// must not: `semgrep --test .semgrep/`. Never imported.
import { createHash, createHmac } from 'node:crypto';
import { jwtVerify } from 'jose';
// ok: no-child-process-in-api
import { readFileSync } from 'node:fs';
// ruleid: no-child-process-in-api
import { execSync } from 'node:child_process';

export function examples(req, res, db, logger, config, schema, token, key) {
  // ruleid: validate-request-body-with-zod
  const name = req.body.name;
  // ruleid: validate-request-body-with-zod
  const { email } = req.body;
  // ok: validate-request-body-with-zod
  const input = schema.parse(req.body);

  // ruleid: no-request-object-into-database
  db('employees').insert(req.body);
  // ruleid: no-request-object-into-database
  db('employees').update({ ...req.body, updated_at: new Date() });
  // ruleid: no-request-object-into-database
  db('employees').where(req.query);
  // ok: no-request-object-into-database
  db('employees').insert({ organization_id: req.auth.organizationId, name: input.name });

  // ruleid: jwt-verify-must-pin-algorithms
  jwtVerify(token, key);
  // ruleid: jwt-verify-must-pin-algorithms
  jwtVerify(token, key, { issuer: 'healthos' });
  // ok: jwt-verify-must-pin-algorithms
  jwtVerify(token, key, { issuer: 'healthos', audience: 'staff', algorithms: ['HS256'] });

  // ruleid: cookie-flags-never-weakened
  res.cookie('refresh', token, { httpOnly: false });
  // ruleid: cookie-flags-never-weakened
  res.cookie('refresh', token, { secure: false, sameSite: 'strict' });
  // ruleid: cookie-flags-never-weakened
  res.cookie('refresh', token, { httpOnly: true, sameSite: 'none' });
  // ok: cookie-flags-never-weakened
  res.cookie('refresh', token, { httpOnly: true, secure: true, sameSite: 'strict' });

  // ruleid: secret-compare-must-be-constant-time
  if (req.query.token === config.WHATSAPP_VERIFY_TOKEN) return;
  // ok: secret-compare-must-be-constant-time
  if (req.query.mode === config.APP_ENV) return;

  // ruleid: no-weak-hash
  createHash('md5');
  // ruleid: no-weak-hash
  createHmac('sha1', key);
  // ok: no-weak-hash
  createHash('sha256');

  // ruleid: no-open-redirect
  res.redirect(req.query.next);
  // ruleid: no-open-redirect
  res.redirect(302, req.query['returnTo']);
  // ok: no-open-redirect
  res.redirect('/login');

  // ruleid: no-secret-in-vite-env
  const apiKey = import.meta.env.VITE_MSG91_API_KEY;
  // ruleid: no-secret-in-vite-env
  const secret = import.meta.env.VITE_APP_SECRET;
  // ok: no-secret-in-vite-env
  const label = import.meta.env.VITE_ENV_LABEL;

  // ruleid: no-statutory-literals-in-payroll
  const pf = 0.12;
  // ruleid: no-statutory-literals-in-payroll
  const ceiling = 15000;
  // ok: no-statutory-literals-in-payroll
  const months = 12;

  // ruleid: no-secrets-in-logs
  logger.info({ uan: input.uan }, 'employee saved');
  // ruleid: no-secrets-in-logs
  logger.warn({ body: req.body }, 'bad request');
  // ok: no-secrets-in-logs
  logger.info({ employeeId: input.id }, 'employee saved');

  execSync('ls');
  return [name, email, apiKey, secret, label, pf, ceiling, months, readFileSync];
}
