import { describe, expect, it } from 'vitest';
import { PAGES } from '@/app/page-permissions';
import { NAV_GROUPS } from '@/app/navigation';
import { WEB_BUILDS, WEB_PRODUCTS, productNavItems, productOfPath } from './registry';
import { PRODUCT_ROUTES, SHARED_PAGES } from './routes';
import { CATALOG } from 'virtual:web-products';

const keyOf = (code) => WEB_PRODUCTS.find((p) => p.code === code)?.key ?? null;

/**
 * The web registry (plan M6c) agrees with the page table and the menu: a page's product is the
 * product whose manifest lists its path, and every menu item a manifest adds is one of its pages.
 */
describe('web product registry', () => {
  it('every product has a code, a key and the parts shared code reads', () => {
    for (const p of WEB_PRODUCTS) {
      expect(p.code).toMatch(/^[A-Z_]+$/);
      expect(p.key).toMatch(/^[a-z]+$/);
      for (const part of [
        'paths',
        'nav',
        'firstPages',
        'headerItems',
        'ownerCards',
        'approvalsCards',
        'reportTabs',
      ])
        expect(Array.isArray(p[part])).toBe(true);
      expect(typeof p.approvalSources).toBe('function');
      expect(typeof p.useBadges).toBe('function');
    }
  });

  it.each(PAGES.map((page) => [page.path, page.product]))('%s belongs to %s', (path, product) => {
    expect(keyOf(productOfPath(path))).toBe(product);
  });

  it('every product menu item is a page of that product', () => {
    for (const item of productNavItems()) expect(productOfPath(item.to)).toBe(item.product);
  });

  it('every menu item has a known group and a unique path and label', () => {
    const groups = NAV_GROUPS.map((g) => g.id);
    for (const item of productNavItems()) expect(groups).toContain(item.group);
    // `/reception` is listed twice on purpose: "Reception & queue" or "My queue", never both.
    const items = NAV_GROUPS.flatMap((g) => g.items.map((i) => `${i.to} ${i.label}`));
    expect(new Set(items).size).toBe(items.length);
  });

  it('no two products claim the same path', () => {
    const all = WEB_PRODUCTS.flatMap((p) => p.paths);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([
    ['hrs', PRODUCT_ROUTES.hrs.pages],
    ['opr', PRODUCT_ROUTES.opr.pages],
  ])('every %s page in the table has a route, and every route a row (plan M6d)', (key, pages) => {
    const table = PAGES.filter((p) => p.product === key).map((p) => p.path);
    expect(pages.map((p) => p.path).sort()).toEqual(table.sort());
  });

  it('every shared page in the table has a route, and every route a row (plan M6e)', () => {
    const table = PAGES.filter((p) => p.product === null).map((p) => p.path);
    expect(SHARED_PAGES.map((p) => p.path).sort()).toEqual(table.sort());
  });

  it('every product has routes, and each build is its own (plan M6e)', () => {
    expect(Object.keys(PRODUCT_ROUTES).sort()).toEqual(WEB_PRODUCTS.map((p) => p.key).sort());
    expect(WEB_BUILDS).toEqual(['app', ...WEB_PRODUCTS.map((p) => p.build)]);
    expect(new Set(WEB_BUILDS).size).toBe(WEB_BUILDS.length);
  });

  it('the web products are the catalog products, each with its build named by its mode (M6f)', () => {
    expect(WEB_PRODUCTS.map((p) => ({ code: p.code, key: p.key, build: p.build }))).toEqual(
      CATALOG.map((p) => ({ code: p.code, key: p.key, build: p.mode })),
    );
  });
});
