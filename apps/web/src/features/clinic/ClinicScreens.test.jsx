import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  apiError,
  callsTo,
  fixture,
  freezeClock,
  json,
  mockApi,
  renderStaff,
} from '@/test/harness';

// Clinic screens (reception, queue, doctors, patients) with responses recorded from the real API.
// In the recorded queue Ravi Kumar has been seen and Sita Devi is waiting (fictional E2E data).

/** The recorded profile, returned by every profile write (as the API does). */
async function openPatient() {
  const fx = await fixture('patient');
  const id = fx.path.split('/').pop();
  const detail = fx.routes[`GET /patients/${id}`];
  const writes = Object.fromEntries(
    ['POST /contacts', 'POST /consents', 'PATCH '].map((k) => {
      const [method, path] = k.split(' ');
      return [`${method} /patients/${id}${path}`, detail];
    }),
  );
  const revoke = detail.contacts?.[0]
    ? `POST /patients/${id}/contacts/${detail.contacts[0].linkId}/revoke`
    : null;
  return { id, ...(await open('patient', revoke ? { ...writes, [revoke]: detail } : writes)) };
}

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}
const queueOf = (fx) => fx.routes['GET /queue'];
const entry = (fx, name) => queueOf(fx).entries.find((e) => e.patient.fullName === name);
const rowOf = async (name) => (await screen.findByRole('link', { name })).closest('tr');

describe('reception', () => {
  it('finds a patient and books a slot with an idempotency key', async () => {
    const patients = (await fixture('patients')).routes['GET /patients'];
    const { fx, calls, user } = await open('reception', {
      'GET /patients': patients,
      'POST /appointments': () =>
        json(201, {
          slotStart: '2026-11-23T17:45:00.000Z',
          patient: { fullName: 'Ravi Kumar' },
          queue: { token: 3, trackingCode: 'abc' },
        }),
    });
    const book = () => screen.getByRole('button', { name: 'Book appointment' });
    // Review H7: a disabled button says what it is waiting for.
    expect(
      await screen.findByRole('button', { name: 'Book appointment' }),
    ).toHaveAccessibleDescription('Find a patient first.');
    await user.type(await screen.findByLabelText('Find patient'), 'Ravi');
    await user.click(await screen.findByRole('button', { name: /^Ravi Kumar/ }));
    expect(book()).toHaveAccessibleDescription('Choose a time.');
    const slot = screen.getAllByRole('button', { name: /^\d{2}:\d{2}$/ })[0];
    await user.click(slot);
    expect(book()).toHaveAccessibleDescription('');
    await user.click(book());
    await waitFor(() => expect(callsTo(calls, 'POST /appointments')).toHaveLength(1));
    const [call] = callsTo(calls, 'POST /appointments');
    expect(call.body).toMatchObject({ doctorId: queueOf(fx).doctor.id, overbook: false });
    expect(call.headers['Idempotency-Key'] ?? call.headers['idempotency-key']).toBeTruthy();
    const copy = await screen.findByRole('button', { name: 'Copy live tracking link' });
    expect(copy.parentElement.textContent).toMatch(/Token 3 for Ravi Kumar at/);
  });

  it('says when no slot is left on the day instead of showing an empty list', async () => {
    const fx = await fixture('reception');
    const key = Object.keys(fx.routes).find((k) => k.endsWith('/slots'));
    const slots = fx.routes[key];
    const past = slots.slots.filter((s) => new Date(s.start) <= new Date(fx.recordedAt));
    await open('reception', { [key]: { ...slots, slots: past } });
    expect(
      await screen.findByText('No slots left on this day. Choose another date, or add a walk-in.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No consultation hours on this day.')).not.toBeInTheDocument();
  });

  it('adds a priority walk-in only with a reason', async () => {
    const patients = (await fixture('patients')).routes['GET /patients'];
    const { calls, user } = await open('reception', {
      'GET /patients': patients,
      'POST /queue/walk-ins': () =>
        json(201, { token: 4, patient: { fullName: 'Sita Devi' }, trackingCode: 'def' }),
    });
    await user.type(await screen.findByLabelText('Find patient'), 'Sita');
    await user.click(await screen.findByRole('button', { name: /^Sita Devi/ }));
    await user.selectOptions(screen.getByLabelText('Priority'), '1');
    await user.type(screen.getByLabelText('Priority reason'), 'Elderly, unwell');
    await user.click(screen.getByRole('button', { name: 'Add walk-in to queue' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /queue/walk-ins')[0]?.body).toMatchObject({
        priority: 1,
        priorityReason: 'Elderly, unwell',
      }),
    );
    const copy = await screen.findByRole('button', { name: 'Copy live tracking link' });
    expect(copy.parentElement.textContent).toMatch(/Token 4 for Sita Devi/);
    // The search starts empty again, so the same patient isn't added twice by accident.
    expect(screen.getByLabelText('Find patient')).toHaveValue('');
  });

  it('runs the queue: call next, start, prioritize and cancel with reasons', async () => {
    const { fx, calls, user } = await open('reception');
    // Review M4: the page title is the menu label.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reception & queue' }),
    ).toBeVisible();
    const sita = entry(fx, 'Sita Devi');
    const doctorId = queueOf(fx).doctor.id;
    await user.click(await screen.findByRole('button', { name: 'Call next' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /queue/call-next')[0]?.body).toEqual({ doctorId }),
    );
    const row = await rowOf('Sita Devi');
    await user.click(within(row).getByRole('button', { name: 'Start' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /queue/entries/${sita.id}/start`)).toHaveLength(1),
    );
    vi.spyOn(window, 'prompt').mockReturnValueOnce('Chest pain').mockReturnValueOnce(null);
    await user.click(within(row).getByRole('button', { name: 'Prioritize' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /queue/entries/${sita.id}/priority`)[0]?.body).toEqual({
        priority: 2,
        reason: 'Chest pain',
      }),
    );
    await user.click(within(row).getByRole('button', { name: 'Cancel' }));
    expect(callsTo(calls, `POST /queue/entries/${sita.id}/cancel`)).toHaveLength(0);
  });

  it('on phones a queue row shows one main action and the rest under More (review 2026-12-15)', async () => {
    await open('reception');
    const row = await rowOf('Sita Devi');
    // Sita is waiting: Call is the main action; the others are folded away below the sm width.
    const main = within(row).getByRole('button', { name: 'Call' });
    expect(main.parentElement).not.toHaveClass('hidden');
    const more = within(row).getByRole('button', { name: 'More actions for Sita Devi' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    const folded = within(row).getByRole('button', { name: 'No-show' }).parentElement;
    expect(folded).toHaveClass('hidden', 'sm:flex');
    await userEvent.setup().click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(folded).not.toHaveClass('hidden');
  });

  it('closes the day only after confirming', async () => {
    const { fx, calls, user } = await open('reception');
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await user.click(await screen.findByRole('button', { name: 'Close day' }));
    expect(callsTo(calls, 'POST /queue/close-day')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Close day' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /queue/close-day')[0]?.body).toMatchObject({
        doctorId: queueOf(fx).doctor.id,
      }),
    );
  });

  it("shows the API's message when an action is refused", async () => {
    const { fx, user } = await open('reception');
    const sita = entry(fx, 'Sita Devi');
    mockApi({
      ...fx.routes,
      [`POST /queue/entries/${sita.id}/no-show`]: () =>
        apiError(409, 'INVALID_STATE', 'This patient is already in consultation'),
    });
    await user.click(within(await rowOf('Sita Devi')).getByRole('button', { name: 'No-show' }));
    expect(await screen.findByText('This patient is already in consultation')).toBeVisible();
  });

  it('a doctor sees only their own queue, without manager actions', async () => {
    await open('doctor-queue');
    expect(await screen.findByRole('heading', { name: 'My queue' })).toBeVisible();
    const row = await rowOf('Sita Devi');
    expect(within(row).queryByRole('button', { name: 'Prioritize' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close day' })).toBeNull();
  });

  it('a doctor is told where to write the note, not how to book', async () => {
    // The recording predates clinical notes; today a doctor also has clinical.write.
    const me = (await fixture('doctor-queue')).routes['GET /auth/me'];
    await open('doctor-queue', {
      'GET /auth/me': { ...me, permissions: [...me.permissions, 'clinical.write'] },
    });
    expect(await screen.findByRole('link', { name: 'Open consultations' })).toHaveAttribute(
      'href',
      '/consultations',
    );
    expect(screen.queryByText(/Book appointments/)).toBeNull();
  });

  it('a doctor with a patient in consultation can open the note from the row', async () => {
    const fx = await fixture('doctor-queue');
    const me = fx.routes['GET /auth/me'];
    const board = queueOf(fx);
    const sita = entry(fx, 'Sita Devi');
    await open('doctor-queue', {
      'GET /auth/me': { ...me, permissions: [...me.permissions, 'clinical.write'] },
      'GET /queue': {
        ...board,
        entries: board.entries.map((e) =>
          e.id === sita.id ? { ...e, status: 'in_consultation' } : e,
        ),
      },
    });
    const row = await rowOf('Sita Devi');
    expect(within(row).getByRole('link', { name: 'Write note for Sita Devi' })).toHaveAttribute(
      'href',
      '/consultations',
    );
  });

  it('the clinic summary lists each doctor', async () => {
    await open('clinic');
    expect(await screen.findByRole('link', { name: 'Dr. Asha Doctor' })).toBeVisible();
  });

  it('the tracking page shows the token and no names', async () => {
    await open('track');
    expect(await screen.findByText('Your token')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Sita|Ravi|Devi|Kumar/);
  });
});

describe('patients', () => {
  it('searches the list by name', async () => {
    const { calls, user } = await open('patients');
    expect(await screen.findByRole('link', { name: 'Ravi Kumar' })).toBeVisible();
    await user.type(screen.getByLabelText('Search by name or number'), 'Ravi');
    await waitFor(() =>
      expect(callsTo(calls, 'GET /patients').some((c) => c.url.includes('q=Ravi'))).toBe(true),
    );
  });

  it('a possible duplicate is shown before saving, then saved on purpose', async () => {
    let attempt = 0;
    const saved = await fixture('patient'); // after saving, the new profile opens
    const detail = Object.entries(saved.routes).find(([k]) => /^GET \/patients\/[^/]+$/.test(k));
    const { calls, user } = await open('patient-new', {
      'GET /patients/p2': { ...detail[1], id: 'p2', fullName: 'kumar RAVI' },
      'POST /patients': () =>
        ++attempt === 1
          ? apiError(409, 'POSSIBLE_DUPLICATE', 'Possible duplicate', {
              matches: [
                {
                  patientId: 'p1',
                  fullName: 'Ravi Kumar',
                  patientNumber: 'P-000001',
                  dateOfBirth: '1990-08-15',
                  reasons: ['same_name', 'same_date_of_birth'],
                },
              ],
            })
          : json(201, { id: 'p2', patient: { id: 'p2' } }),
    });
    await user.type(await screen.findByLabelText('Full name'), 'kumar RAVI');
    // The breadcrumb names the page as new, not "Details" (review M10).
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByText('New'),
    ).toBeVisible();
    await user.type(screen.getByLabelText('Date of birth'), '1990-08-15');
    await user.type(screen.getByLabelText('Phone number'), '9000000402');
    await user.click(
      screen.getByLabelText('Patient has read and acknowledged the privacy notice (required)'),
    );
    await user.click(screen.getByRole('button', { name: 'Register patient' }));
    expect(await screen.findByText('This person may already be registered:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ravi Kumar (P-000001)' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Not the same person — register anyway' }));
    await waitFor(() => expect(callsTo(calls, 'POST /patients')).toHaveLength(2));
    expect(callsTo(calls, 'POST /patients')[1].body).toMatchObject({
      fullName: 'kumar RAVI',
      confirmNotDuplicate: true,
      privacyNoticeAcknowledged: true,
    });
    expect(await screen.findByRole('heading', { name: 'kumar RAVI' })).toBeVisible();
    // Saving says so, with the new patient number (review M10).
    expect(screen.getByText(/^Patient registered as P-\d+\.$/)).toBeVisible();
  });

  it('a patient profile links a phone, records consent and a privacy request', async () => {
    const { id, calls, user } = await openPatient();
    expect(await screen.findByRole('heading', { name: 'Ravi Kumar' })).toBeVisible();
    await user.type(screen.getByLabelText('Phone to link'), '9000000499');
    await user.selectOptions(screen.getByLabelText('Relationship'), 'parent');
    await user.click(screen.getByRole('button', { name: 'Link phone' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /patients/${id}/contacts`)[0]?.body).toMatchObject({
        relationship: 'parent',
      }),
    );
    await user.click(screen.getAllByRole('button', { name: 'Record yes' })[0]);
    await waitFor(() => expect(callsTo(calls, `POST /patients/${id}/consents`)).toHaveLength(1));

    await user.selectOptions(screen.getByLabelText('Request type'), 'erasure');
    await user.type(screen.getByLabelText('Request details'), 'Asked at the desk');
    await user.click(screen.getByRole('button', { name: 'Record request' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /privacy/requests')[0]?.body).toMatchObject({
        patientId: id,
        requestType: 'erasure',
      }),
    );
  });

  it('asks before authorizing a family link on the patient profile', async () => {
    const fx = await fixture('patient');
    const id = fx.path.split('/').pop();
    const detail = fx.routes[`GET /patients/${id}`];
    const pending = {
      ...detail,
      contacts: detail.contacts.map((c) => ({ ...c, authorizationStatus: 'pending' })),
    };
    const link = pending.contacts[0];
    const authorize = `POST /patients/${id}/contacts/${link.linkId}/authorize`;
    const { calls, user } = await open('patient', {
      [`GET /patients/${id}`]: pending,
      [authorize]: detail,
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await user.click(await screen.findByRole('button', { name: 'Authorize' }));
    expect(confirm).toHaveBeenCalledWith(
      `Authorize ${link.phone} to act for ${detail.fullName}? Do this only after confirming the relationship.`,
    );
    expect(callsTo(calls, authorize)).toHaveLength(0);
    confirm.mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Authorize' }));
    await waitFor(() => expect(callsTo(calls, authorize)).toHaveLength(1));
  });

  it('marks a patient inactive only after confirming, and removes a link with a reason', async () => {
    const { id, calls, user } = await openPatient();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(await screen.findByRole('button', { name: 'Mark inactive' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /patients/${id}`)[0]?.body).toEqual({ status: 'inactive' }),
    );
    vi.spyOn(window, 'prompt').mockReturnValue('Phone belongs to someone else now');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key.endsWith('/revoke'))?.body).toEqual({
        reason: 'Phone belongs to someone else now',
      }),
    );
  });
});

describe('doctors', () => {
  it('adds a doctor', async () => {
    const { calls, user } = await open('doctors');
    await user.click(await screen.findByRole('button', { name: 'Add doctor' }));
    await user.type(screen.getByLabelText('Name shown to patients'), 'Dr. Bala Test');
    await user.type(screen.getByLabelText('Specialization'), 'Paediatrics');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /doctors')[0]?.body).toMatchObject({
        displayName: 'Dr. Bala Test',
        specialization: 'Paediatrics',
      }),
    );
  });

  it('lists doctor logins first when linking a login account', async () => {
    const { user } = await open('doctors');
    await user.click(await screen.findByRole('button', { name: 'Add doctor' }));
    const select = screen.getByLabelText('Login account (optional)');
    const groups = within(select).getAllByRole('group');
    expect(groups.map((g) => g.getAttribute('label'))).toEqual(['Doctors', 'Other staff']);
    expect(
      within(groups[0])
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Dr. Asha Doctor (doctor@e2e.test)']);
  });

  it('labels each field of the weekly hours', async () => {
    const { user } = await open('doctors');
    await user.click(await screen.findByRole('button', { name: /^Dr\. Asha Doctor/ }));
    await user.click(await screen.findByRole('button', { name: 'Add session' }));
    expect(screen.queryByText(/^Columns:/)).toBeNull();
    expect(screen.getAllByText('Slot (minutes)').length).toBeGreaterThan(1);
    expect(screen.getAllByText('Patients per slot').length).toBeGreaterThan(1);
  });

  it('edits weekly hours and adds a day off', async () => {
    const { fx, calls, user } = await open('doctors');
    const id = fx.routes['GET /doctors'].data[0].id;
    await user.click(await screen.findByRole('button', { name: /^Dr\. Asha Doctor/ }));
    await user.click(await screen.findByRole('button', { name: 'Add session' }));
    await user.click(screen.getByRole('button', { name: 'Save hours' }));
    await waitFor(() => expect(callsTo(calls, `PUT /doctors/${id}/schedule`)).toHaveLength(1));
    expect(callsTo(calls, `PUT /doctors/${id}/schedule`)[0].body.sessions.length).toBe(8);
    expect(await screen.findByText('Weekly hours saved for Dr. Asha Doctor.')).toBeVisible();

    await user.type(screen.getByLabelText('Date off'), '2026-12-25');
    await user.type(screen.getByLabelText('Reason'), 'Conference');
    await user.click(screen.getByRole('button', { name: 'Add day off' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /doctors/${id}/time-off`)[0]?.body).toEqual({
        date: '2026-12-25',
        reason: 'Conference',
      }),
    );
    expect(await screen.findByText(/^Day off added: /)).toBeVisible();
  });
});
