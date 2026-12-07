import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Product independence (Suntek Part 1 §4.3): hospital modules must not import HR modules and HR
 * modules must not import hospital modules. Shared code lives in `src/core` and shared modules.
 */
const modulesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/modules');
const MGT = [
  'hr-attendance',
  'hr-claims',
  'hr-employees',
  'hr-leave',
  'hr-payroll',
  'hr-statutory',
  'tasks',
  'device',
  'messages',
  'org-structure',
  'otp',
  'people-analytics',
];
const OPS = [
  'clinic',
  'patients',
  'patient-accounts',
  'whatsapp',
  'notifications',
  'encounters',
  'ipd',
  'billing',
  'pharmacy',
  'lab',
  'nursing',
  'clinical',
  'intelligence',
  'role-analytics',
];

function importsOf(dir) {
  const out = [];
  for (const f of fs.readdirSync(path.join(modulesDir, dir))) {
    if (!f.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(modulesDir, dir, f), 'utf8');
    for (const m of src.matchAll(/from '\.\.\/([^/']+)\//g))
      out.push({ file: `${dir}/${f}`, target: m[1] });
  }
  return out;
}

describe('product boundaries', () => {
  it('Suntek-OPR modules import no Suntek-HRS module', () => {
    const bad = OPS.flatMap(importsOf).filter((i) => MGT.includes(i.target));
    expect(bad).toEqual([]);
  });

  it('Suntek-HRS modules import no Suntek-OPR module', () => {
    const bad = MGT.flatMap(importsOf).filter((i) => OPS.includes(i.target));
    expect(bad).toEqual([]);
  });
});
