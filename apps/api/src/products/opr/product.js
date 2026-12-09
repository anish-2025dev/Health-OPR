/**
 * Suntek-OPR: what the platform needs to know about the product, as data only (plan decision 22).
 * The database code (`SUNTEK_OPS`) and the `ops` mode and alias never change.
 */
export default Object.freeze({
  code: 'SUNTEK_OPS',
  key: 'opr',
  label: 'Suntek-OPR',
  // Shown in API errors (`error.product`), kept from before the registry.
  slug: 'suntek-ops',
  // `PRODUCT_MODE` value that serves only this product.
  mode: 'ops',
  // Every route is also served under this prefix (`/api/v1/ops/...`).
  aliasPath: '/ops',
  // Served at the root paths (`/api/v1/...`) that clients use today. True for HRS and OPR only.
  legacyRootMount: true,
});
