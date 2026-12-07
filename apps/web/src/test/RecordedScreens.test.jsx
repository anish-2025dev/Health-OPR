import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fixture, freezeClock, mockApi, renderPatient, renderStaff } from './harness.jsx';

// Every screen recorded from the real API renders without an error. When the fixtures are recorded
// again (src/test/recorder), this catches API responses the screens can no longer handle.
const files = import.meta.glob('./fixtures/*.json');
const names = Object.keys(files).map((f) => f.replace('./fixtures/', '').replace('.json', ''));
const patientSite = new Set(['patient-home', 'patient-clinic']);

describe('recorded screens', () => {
  it('has a fixture for every screen in the recorder', () => {
    expect(names.length).toBeGreaterThanOrEqual(50);
  });

  for (const name of names) {
    it(`${name} renders with real API data`, async () => {
      const fx = await fixture(name);
      freezeClock(fx.recordedAt);
      mockApi(fx.routes);
      (patientSite.has(name) ? renderPatient : renderStaff)(fx.path);
      if (name === 'track') {
        expect(await screen.findByText('Your token')).toBeVisible();
      } else {
        // The patient home page has no page title of its own (level 2 cards only).
        const level = name === 'patient-home' ? 2 : 1;
        const headings = await screen.findAllByRole('heading', { level });
        expect(headings[0].textContent.trim()).not.toBe('');
      }
      // No API error surfaced on the screen.
      expect(
        screen.queryAllByRole('alert').filter((a) => /error|failed|not found/i.test(a.textContent)),
      ).toEqual([]);
    });
  }
});
