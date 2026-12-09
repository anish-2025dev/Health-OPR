/**
 * Suntek-HRS: what the platform needs to know about the product, as data only (plan decision 22).
 * The database code (`SUNTEK_MGT`) and the `mgt` mode and alias never change.
 */
export default Object.freeze({
  code: 'SUNTEK_MGT',
  key: 'hrs',
  label: 'Suntek-HRS',
  // Shown in API errors (`error.product`), kept from before the registry.
  slug: 'suntek-mgt',
  // `PRODUCT_MODE` value that serves only this product.
  mode: 'mgt',
  // Every route is also served under this prefix (`/api/v1/mgt/...`).
  aliasPath: '/mgt',
  // Served at the root paths (`/api/v1/...`) that clients use today. True for HRS and OPR only.
  legacyRootMount: true,
});
