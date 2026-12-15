import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

// Fictional people and generic clinical text only; medicine names are placeholders.
const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});
afterEach(() => vi.restoreAllMocks());

const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const PRODUCTS = [
  { product: 'SUNTEK_OPS', visible: true, writable: true },
  { product: 'SUNTEK_MGT', visible: true, writable: true },
];
const me = (role, permissions) => ({
  user: {
    id: 'u1',
    email: `${role}@example.test`,
    fullName: 'Test Staff',
    mustChangePassword: false,
  },
  organization: ORG,
  roles: [{ role, label: role, branchId: null }],
  permissions,
  // The clinical module is switched on for this fictional hospital (owner decision D1).
  modules: { nursing: true, clinical: true },
  branchIds: null,
  employee: null,
  products: PRODUCTS,
  entitlementMode: 'enforce',
});
const DOCTOR = me('doctor', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'queue.manage',
  'pharmacy.read',
  'lab.read',
  'lab.order',
  'clinical.read',
  'clinical.write',
  'clinical.sign',
  'prescriptions.read',
]);
const NURSE = me('nurse', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'queue.manage',
  'clinical.read',
  'prescriptions.read',
]);
const PHARMACIST = me('pharmacist', [
  'branches.read',
  'patients.read',
  'pharmacy.read',
  'pharmacy.manage',
  'pharmacy.dispense',
  'prescriptions.read',
]);
const RECEPTION = me('receptionist', [
  'branches.read',
  'patients.read',
  'appointments.read',
  'appointments.manage',
  'queue.manage',
]);

const PATIENT = { id: 'p1', fullName: 'Asha Patient', patientNumber: 'SR-0001' };
const WORKLIST = {
  doctor: { id: 'd1', displayName: 'Dr Test', branchName: 'Main' },
  date: '2026-12-06',
  isToday: true,
  queue: [
    {
      queueEntryId: 'q1',
      token: 3,
      kind: 'walk_in',
      status: 'waiting',
      priority: 0,
      slotStart: null,
      appointmentId: null,
      patient: PATIENT,
      encounterId: null,
      consultation: null,
    },
  ],
  inpatients: [],
};
const LINE = {
  id: 'li1',
  lineNo: 1,
  medicineName: 'Sample tablet 500 mg',
  inventoryItem: { id: 'i1', name: 'Sample tablet', strength: '500 mg', unit: 'tablet' },
  dose: '1 tablet',
  frequency: 'twice daily',
  duration: '5 days',
  route: 'oral',
  instructions: 'after food',
  quantity: 10,
  dispensed: { count: 0, quantity: 0, lastAt: null },
  pending: true,
};
const NOTE = {
  id: 'n1',
  status: 'draft',
  patient: PATIENT,
  doctor: { id: 'd1', displayName: 'Dr Test' },
  branch: { id: 'b1', name: 'Main' },
  encounter: { id: 'e1', visitType: 'opd', startedAt: '2026-12-06T04:00:00Z' },
  isMine: true,
  sections: {
    chiefComplaint: null,
    history: null,
    examination: null,
    assessment: null,
    plan: null,
  },
  icd10Code: null,
  followUpDate: null,
  signedAt: null,
  createdAt: '2026-12-06T04:00:00Z',
  updatedAt: '2026-12-06T04:00:00Z',
  prescription: null,
  addenda: [],
};
const SIGNED = {
  ...NOTE,
  status: 'signed',
  isMine: false,
  signedAt: '2026-12-06T05:00:00Z',
  sections: { ...NOTE.sections, chiefComplaint: 'Fictional cough', assessment: 'Mild' },
  prescription: {
    id: 'rx1',
    status: 'signed',
    notes: null,
    signedAt: '2026-12-06T05:00:00Z',
    items: [LINE],
  },
  addenda: [
    {
      id: 'ad1',
      noteId: 'n1',
      text: 'Fictional addendum',
      author: 'Dr Test',
      createdAt: '2026-12-06T06:00:00Z',
    },
  ],
};

function renderAt(path, who, extra = {}) {
  const calls = [];
  const routes = {
    'GET /clinical/worklist': () => json(200, WORKLIST),
    'GET /clinical/notes': () => json(200, { data: [] }),
    'GET /clinical/notes/n1': () => json(200, NOTE),
    'GET /pharmacy/items': () =>
      json(200, {
        data: [
          {
            id: 'i1',
            name: 'Sample tablet',
            strength: '500 mg',
            unit: 'tablet',
            active: true,
            usableQty: 40,
            salePrice: '2.00',
            branch: { id: 'b1', name: 'Main' },
          },
        ],
      }),
    ...extra,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, who);
    calls.push({
      key,
      url: String(url),
      body: init.body ? JSON.parse(init.body) : undefined,
      headers: init.headers,
    });
    return routes[key] ? routes[key]() : json(200, { data: [] });
  });
  tokenStore.clear();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('Consultations (HMS P7)', () => {
  it("a doctor starts a consultation from today's queue", async () => {
    const calls = renderAt('/consultations', DOCTOR, {
      'POST /clinical/consultations': () => json(201, NOTE),
    });
    expect(await screen.findByRole('heading', { name: 'Consultations' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Consultations' }).length).toBeGreaterThan(0);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start consultation' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /clinical/consultations')?.body).toEqual({
        queueEntryId: 'q1',
      }),
    );
    expect(await screen.findByText('Consultation note (draft)')).toBeTruthy();
  });

  it('unsigned notes come first; recent notes show 5 at a time (review 2026-12-15)', async () => {
    const notes = Array.from({ length: 7 }, (_, i) => ({
      ...NOTE,
      id: `n${i}`,
      status: i < 2 ? 'draft' : 'signed',
      patient: { ...PATIENT, fullName: `Patient ${i}` },
      chiefComplaint: 'Fever',
    }));
    renderAt('/consultations', DOCTOR, {
      'GET /clinical/notes': () => json(200, { data: notes }),
    });
    const unsigned = await screen.findByRole('heading', { name: 'Unsigned notes (2)' });
    const box = unsigned.closest('section');
    expect(within(box).getAllByRole('link', { name: /^Patient [01]$/ })).toHaveLength(2);
    const recent = screen.getByRole('heading', { name: 'My recent notes' }).closest('section');
    expect(within(recent).getAllByRole('link', { name: /^Patient/ })).toHaveLength(5);
    await userEvent
      .setup()
      .click(within(recent).getByRole('button', { name: 'Show more (2 not shown)' }));
    expect(within(recent).getAllByRole('link', { name: /^Patient/ })).toHaveLength(7);
  });

  it('the author writes, prescribes and signs the draft', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = renderAt('/consultations/notes/n1', DOCTOR, {
      'PUT /clinical/notes/n1': () => json(200, NOTE),
      'POST /clinical/notes/n1/sign': () => json(200, SIGNED),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Chief complaint'), 'Fictional cough');
    await user.type(screen.getByLabelText('ICD-10 code (optional)'), 'J06.9');
    await user.click(screen.getByRole('button', { name: 'Add medicine' }));
    await user.selectOptions(screen.getByLabelText('Pharmacy item (optional)'), 'i1');
    await user.type(screen.getByLabelText('Dose'), '1 tablet');
    await user.type(screen.getByLabelText('Quantity'), '10');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      const put = calls.find((c) => c.key === 'PUT /clinical/notes/n1');
      expect(put.body.chiefComplaint).toBe('Fictional cough');
      expect(put.body.icd10Code).toBe('J06.9');
      expect(put.body.prescription.items).toEqual([
        {
          medicineName: 'Sample tablet 500 mg',
          inventoryItemId: 'i1',
          dose: '1 tablet',
          frequency: null,
          duration: null,
          route: null,
          instructions: null,
          quantity: 10,
        },
      ]);
    });
    expect(screen.getByRole('link', { name: 'Order lab tests' }).getAttribute('href')).toContain(
      'encounterId=e1',
    );
    await user.click(screen.getByRole('button', { name: 'Sign note' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /clinical/notes/n1/sign')).toBe(true),
    );
  });

  it('asks before leaving a note with unsaved changes, and shows when the draft was saved', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    let current = NOTE; // the API returns the saved note on the next read too
    renderAt('/consultations/notes/n1', DOCTOR, {
      'GET /clinical/notes/n1': () => json(200, current),
      'PUT /clinical/notes/n1': () => {
        current = { ...NOTE, updatedAt: '2026-12-06T05:30:00Z' };
        return json(200, current);
      },
    });
    const user = userEvent.setup();
    const complaint = await screen.findByLabelText('Chief complaint');
    expect(screen.getByText(/^Draft saved at /)).toBeTruthy();
    const leaveBlocked = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leaveBlocked()).toBe(false);

    await user.type(complaint, 'Fictional fever');
    expect(screen.getByText('Unsaved changes.')).toBeTruthy();
    expect(leaveBlocked()).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Patient history' }));
    expect(confirm).toHaveBeenCalledWith('You have unsaved changes. Leave anyway?');
    expect(screen.getByLabelText('Chief complaint').value).toBe('Fictional fever');

    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved at 6 Dec 2026, 11:00 am.')).toBeTruthy();
    expect(leaveBlocked()).toBe(false);
  });

  it('a nurse reads a signed note with its addenda and cannot edit', async () => {
    renderAt('/consultations/notes/n1', NURSE, {
      'GET /clinical/notes/n1': () => json(200, SIGNED),
    });
    expect(await screen.findByText('Fictional cough')).toBeTruthy();
    expect(screen.getByText('Fictional addendum')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByLabelText('Add an addendum')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Consultations' })).toBeNull();
  });

  it('a pharmacist dispenses a prescription line with its link and a request key', async () => {
    let dispensed = false;
    const calls = renderAt('/pharmacy?tab=prescriptions', PHARMACIST, {
      // Once dispensed, the line no longer waits, so the API leaves the prescription out.
      'GET /clinical/prescriptions': () =>
        json(200, {
          data: dispensed
            ? []
            : [
                {
                  id: 'rx1',
                  status: 'signed',
                  notes: null,
                  signedAt: '2026-12-06T05:00:00Z',
                  patient: PATIENT,
                  doctor: 'Dr Test',
                  branch: { id: 'b1', name: 'Main' },
                  items: [LINE],
                },
              ],
        }),
      'POST /pharmacy/dispenses': () => {
        dispensed = true;
        return json(201, {
          id: 'dp1',
          quantity: 10,
          item: { name: 'Sample tablet', strength: '500 mg', unit: 'tablet' },
          bill: { billNumber: 'B-0001' },
        });
      },
    });
    const card = (
      await screen.findByRole('heading', { name: 'Prescriptions to dispense' })
    ).closest('section');
    expect(await within(card).findByText(/Sample tablet 500 mg · 1 tablet/)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(within(card).getByRole('button', { name: 'Dispense' }));
    await user.click(within(card).getByRole('button', { name: 'Confirm dispense' }));
    await waitFor(() => {
      const post = calls.find((c) => c.key === 'POST /pharmacy/dispenses');
      expect(post.body).toEqual({
        patientId: 'p1',
        itemId: 'i1',
        quantity: 10,
        prescriptionItemId: 'li1',
      });
      expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    });
    // The confirmation stays on screen after the prescription leaves the list.
    expect(
      await screen.findByText(
        'Dispensed 10 tablet of Sample tablet 500 mg to Asha Patient; added to bill B-0001.',
      ),
    ).toBeTruthy();
    expect(await within(card).findByText('No prescriptions waiting.')).toBeTruthy();
  });

  it('offers no Dispense once the prescribed quantity is given; a part-fill offers the rest', async () => {
    // Owner decision 2026-12-14: no Dispense on fully dispensed lines.
    const done = {
      ...LINE,
      id: 'li1',
      dispensed: { count: 1, quantity: 10, lastAt: '2026-12-06T06:00:00Z' },
      pending: false,
    };
    const part = {
      ...LINE,
      id: 'li2',
      lineNo: 2,
      medicineName: 'Sample syrup',
      dispensed: { count: 1, quantity: 4, lastAt: '2026-12-06T06:00:00Z' },
      pending: false,
    };
    renderAt('/pharmacy?tab=prescriptions', PHARMACIST, {
      'GET /clinical/prescriptions': () =>
        json(200, {
          data: [
            {
              id: 'rx1',
              status: 'signed',
              notes: null,
              signedAt: '2026-12-06T05:00:00Z',
              patient: PATIENT,
              doctor: 'Dr Test',
              branch: { id: 'b1', name: 'Main' },
              items: [done, part],
            },
          ],
        }),
    });
    const card = (
      await screen.findByRole('heading', { name: 'Prescriptions to dispense' })
    ).closest('section');
    expect(await within(card).findByText('Fully dispensed (10)')).toBeTruthy();
    expect(within(card).getByText('Dispensed 4 of 10')).toBeTruthy();
    const buttons = within(card).getAllByRole('button', { name: 'Dispense' });
    expect(buttons).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(buttons[0]);
    expect(within(card).getByLabelText('Quantity for Sample syrup')).toHaveValue('6');
  });

  it('the timeline shows only the sections the server returns', async () => {
    renderAt('/patients/p1/timeline', RECEPTION, {
      'GET /clinical/patients/p1/timeline': () =>
        json(200, {
          patient: PATIENT,
          sections: {
            encounters: [
              {
                id: 'e1',
                visitType: 'opd',
                status: 'closed',
                startedAt: '2026-12-06T04:00:00Z',
                branch: 'Main',
                doctor: 'Dr Test',
              },
            ],
          },
        }),
    });
    expect(await screen.findByRole('heading', { name: 'Visits' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Consultation notes' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Prescriptions' })).toBeNull();
  });

  it('without the clinical module the patient history page does not open', async () => {
    renderAt('/patients/p1/timeline', {
      ...RECEPTION,
      modules: { nursing: false, clinical: false },
    });
    expect(await screen.findByText('No access')).toBeTruthy();
  });

  it('reception has no consultations page', async () => {
    renderAt('/consultations', RECEPTION);
    expect(await screen.findByText('No access')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Consultations' })).toBeNull();
  });
});
