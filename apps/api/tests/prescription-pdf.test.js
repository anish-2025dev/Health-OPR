import { describe, expect, it } from 'vitest';
import { renderPrescriptionPdf } from '../src/products/opr/modules/clinical/prescription-pdf.js';

const countPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;

describe('e-Prescription PDF generator', () => {
  it('renders a single-page PDF buffer for a short signed prescription without an extra footer page', async () => {
    const buf = await renderPrescriptionPdf({
      organization: { name: 'Sunrise Hospital' },
      branch: { name: 'Main Branch' },
      doctor: { displayName: 'Dr. Kavya Iyer' },
      patient: { fullName: 'Asha Rao', patientNumber: 'P-000012' },
      prescription: {
        id: 'rx-1',
        signedAt: '2026-12-26T10:00:00Z',
        notes: 'Drink plenty of fluids.',
        items: [
          {
            medicineName: 'Paracetamol 500 mg',
            dose: '1 tab',
            frequency: 'TID',
            duration: '5 days',
            route: 'Oral',
            instructions: 'After food',
            quantity: 15,
          },
        ],
      },
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(500);
    expect(countPages(buf)).toBe(1);
  });

  it('paginates cleanly onto multiple pages for a long prescription', async () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      medicineName: `Fictional Medicine ${i + 1} 500 mg`,
      dose: '1 tab',
      frequency: 'BID',
      duration: '7 days',
      route: 'Oral',
      instructions: 'Take with warm water after meals',
      quantity: 14,
    }));
    const buf = await renderPrescriptionPdf({
      organization: { name: 'Sunrise Hospital' },
      branch: { name: 'Main Branch' },
      doctor: { displayName: 'Dr. Kavya Iyer' },
      patient: { fullName: 'Asha Rao', patientNumber: 'P-000012' },
      prescription: {
        id: 'rx-2',
        signedAt: '2026-12-26T10:00:00Z',
        notes: 'Review after seven days.',
        items,
      },
    });
    expect(countPages(buf)).toBeGreaterThanOrEqual(2);
  });
});
