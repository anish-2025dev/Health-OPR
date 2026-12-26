import { describe, expect, it } from 'vitest';
import { renderPrescriptionPdf } from '../src/products/opr/modules/clinical/prescription-pdf.js';

describe('e-Prescription PDF generator', () => {
  it('renders a valid PDF buffer for a signed prescription without clinical note text', async () => {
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
  });
});
