import { describe, expect, it, vi } from 'vitest';

/**
 * Proof that a new product needs no edit to shared web code (plan M8): a made-up third product
 * whose manifest joins the generated product list gets its menu item, under the same visibility
 * rule as HRS and OPR. The manifest lives only in this test; nothing in `src` knows it.
 */
const PROOF = Object.freeze({
  code: 'PROOF_DEMO',
  key: 'proof',
  label: 'Proof',
  build: 'proof',
  shell: { badge: 'Proof', navLabel: 'Proof', tagline: 'Proof', taglineClassName: '' },
  paths: ['/proof-notes'],
  nav: [
    {
      group: 'my',
      order: 5,
      to: '/proof-notes',
      label: 'Proof notes',
      show: (a) => a.can('proof_notes.read'),
    },
  ],
  firstPages: [],
  headerItems: [],
  ownerCards: [],
  approvalsCards: [],
  reportTabs: [],
  approvalSources: () => [],
  useBadges: () => ({}),
});

vi.mock('virtual:web-products', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, MANIFESTS: [...real.MANIFESTS, PROOF] };
});

const { navFor } = await import('@/app/navigation');
const { productOfPath } = await import('./registry');

const auth = (products) => ({
  me: { products },
  can: (p) => p === 'proof_notes.read',
});
const labels = (a, build) => navFor(a, build).flatMap((g) => g.items.map((i) => i.label));

describe('a third product in the web app (plan M8)', () => {
  it('its pages belong to it', () => {
    expect(productOfPath('/proof-notes')).toBe('PROOF_DEMO');
  });

  it('its menu item shows when the organization uses it', () => {
    expect(labels(auth([{ product: 'PROOF_DEMO', visible: true }]))).toContain('Proof notes');
  });

  it('its menu item is hidden when the organization does not use it', () => {
    expect(labels(auth([{ product: 'SUNTEK_MGT', visible: true }]))).not.toContain('Proof notes');
  });

  it('its own build has its item, and another product’s build does not', () => {
    const a = auth([{ product: 'PROOF_DEMO', visible: true }]);
    expect(labels(a, 'proof')).toContain('Proof notes');
    expect(labels(a, 'mgt')).not.toContain('Proof notes');
  });
});
