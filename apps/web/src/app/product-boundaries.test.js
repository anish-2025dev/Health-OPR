import { describe, expect, it } from 'vitest';
import {
  COMPOSITION_ROOTS,
  WEB_SRC,
  importsOf,
  ownerOf,
  rel,
  unownedFeatures,
  walk,
} from '@/test/ownership';

/**
 * Web product boundaries (multi-product plan test rule 1, ADR 0012): an HRS feature never imports an
 * OPR feature and the reverse, and shared code imports no product. The route trees and menus that
 * compose both products today are the exception until M6 replaces them with the web registry.
 *
 * Today's couplings were recorded on 2026-12-09, each with the phase that removes it. An exception
 * that no longer matches fails the test, so it is deleted when fixed.
 */
const EXCEPTIONS = [
  {
    from: 'app/AppLayout.jsx',
    to: ['features/approvals', 'features/attendance', 'features/messages'],
    why: 'header check-in, inbox and messages badge of HRS in the shared layout',
    until: 'M6c (web registry contributes header items)',
  },
  {
    from: 'features/analytics/AnalyticsPage.jsx',
    to: ['features/clinic'],
    why: 'C3: clinic analytics section in the shared analytics page',
    until: 'M6c (dashboard cards from products)',
  },
  {
    from: 'features/analytics/OwnerBoard.jsx',
    to: ['features/approvals'],
    why: 'C3: owner dashboard shows HRS approvals',
    until: 'M6c (dashboard cards from products)',
  },
  {
    from: 'features/analytics/OwnerDashboardPage.jsx',
    to: ['features/attendance', 'features/intelligence'],
    why: 'C3: owner dashboard shows HRS and OPR sections',
    until: 'M6c (dashboard cards from products)',
  },
  {
    from: 'lib/money.js',
    to: ['features/payroll'],
    why: 'shared money helper borrows the payroll rupee formatter',
    until: 'M6b (formatter moves to lib)',
  },
];

const area = (p) => p.split('/').slice(0, 2).join('/');

const violations = walk(WEB_SRC)
  .map(rel)
  .filter((r) => !/\.test\.jsx?$/.test(r) && !r.startsWith('test/'))
  .filter((r) => !COMPOSITION_ROOTS.includes(r))
  .flatMap((from) => {
    const owner = ownerOf(from);
    return importsOf(`${WEB_SRC}/${from}`)
      .filter((to) => {
        const target = ownerOf(to);
        return target && target !== 'shared' && target !== owner;
      })
      .map((to) => ({ from, to: area(to) }));
  });

const allowed = (v) => EXCEPTIONS.some((e) => e.from === v.from && e.to.includes(v.to));

describe('web product boundaries', () => {
  it('every feature folder has an owner', () => {
    expect(unownedFeatures()).toEqual([]);
  });

  it('no product imports another product, and shared code imports no product', () => {
    expect(violations.filter((v) => !allowed(v))).toEqual([]);
  });

  it('every exception is still needed', () => {
    const stale = EXCEPTIONS.flatMap((e) =>
      e.to
        .filter((to) => !violations.some((v) => v.from === e.from && v.to === to))
        .map((to) => `${e.from} -> ${to}`),
    );
    expect(stale).toEqual([]);
  });

  it('every exception says why and until when', () => {
    for (const e of EXCEPTIONS) {
      expect(e.why).toBeTruthy();
      expect(e.until).toBeTruthy();
    }
  });
});
