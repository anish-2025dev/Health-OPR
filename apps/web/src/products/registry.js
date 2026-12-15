import { MANIFESTS } from 'virtual:web-products';

/**
 * The web product registry (plan M6c, ADR 0012). Shared code (menu, first page, product
 * visibility, header, approval inbox, owner dashboard) reads products only through it.
 *
 * The product list comes from the API product catalog (plan M6f): `vite.config.js` generates
 * `virtual:web-products` with each product's `src/products/<key>/manifest.js`. A product's own
 * build has only that product.
 */
export const WEB_PRODUCTS = Object.freeze([...MANIFESTS]);

/**
 * The web builds: `app`, the combined app that is deployed, and each product's own build (plan
 * M6e). A product's build has its pages and the shared pages only.
 */
export const WEB_BUILDS = Object.freeze(['app', ...WEB_PRODUCTS.map((p) => p.build)]);

/** The products in a build. */
export const productsOfBuild = (build, products = WEB_PRODUCTS) =>
  build === 'app' ? products : products.filter((p) => p.build === build);

/** The product code a page belongs to, or null for a shared page. */
export function productOfPath(path, products = WEB_PRODUCTS) {
  const owner = products.find((p) =>
    p.paths.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)),
  );
  return owner?.code ?? null;
}

/** Every product's menu items, with the product code each belongs to. */
export const productNavItems = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.nav.map((item) => ({ ...item, product: p.code })));

/** Every product's first-page candidates, with the product code. */
export const productFirstPages = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.firstPages.map((f) => ({ ...f, product: p.code })));

/** Header components of every product, in registry order. */
export const productHeaderItems = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.headerItems);

/** Owner dashboard cards of every product, with the product code. */
export const productOwnerCards = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.ownerCards.map((c) => ({ ...c, product: p.code })));

/** "Waiting for me" cards of every product, with the product code. */
export const productApprovalsCards = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.approvalsCards.map((c) => ({ ...c, product: p.code })));

/** Reports tabs of every product, with the product code. */
export const productReportTabs = (products = WEB_PRODUCTS) =>
  products.flatMap((p) => p.reportTabs.map((t) => ({ ...t, product: p.code })));

/** Approval sources of the products the organization uses (`visible(code)`). */
export const productApprovalSources = (auth, visible, products = WEB_PRODUCTS) =>
  products.filter((p) => visible(p.code)).flatMap((p) => p.approvalSources(auth));

/**
 * Menu badge counts of every product. Each manifest's `useBadges` is a hook; the registry is a
 * fixed list, so the hooks run in the same order on every render.
 */
export function useProductBadges(auth, products = WEB_PRODUCTS) {
  return Object.assign({}, ...products.map((p) => p.useBadges(auth)));
}
