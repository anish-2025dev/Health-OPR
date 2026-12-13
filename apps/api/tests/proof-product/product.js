/**
 * The proof product (multi-product plan rule 6, M8): a tiny fictional product that exists only in
 * the test suite. It is added the way a real product is (see `docs/architecture/adding-a-product.md`):
 * product-owned files plus one catalog entry. If adding it ever needs a change elsewhere, the proof
 * product test fails. Never in the production catalog (a unit test checks).
 */
export default Object.freeze({
  code: 'PROOF_DEMO',
  key: 'proof',
  label: 'Proof product (tests only)',
  slug: 'proof-demo',
  mode: 'proof',
  aliasPath: '/proof',
  // A new product answers only under its own prefix (plan rule 4).
  legacyRootMount: false,
});
