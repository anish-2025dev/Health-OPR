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
  renderPatient,
} from '@/test/harness';

// Patient website with responses recorded from the real API (fictional patient "Priya Patient").
const BASE = '/public/clinics/e2e-clinic';

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderPatient(fx.path);
  return { fx, calls, user: userEvent.setup() };
}

describe('patient sign-in', () => {
  it('signs in with the code shown in demo mode', async () => {
    const home = await fixture('patient-home');
    let signedIn = false;
    const { calls, user } = await open('patient-home', {
      'POST /patient-auth/refresh': () =>
        signedIn ? json(200, { accessToken: 't' }) : apiError(401, 'UNAUTHENTICATED', 'No session'),
      'POST /patient-auth/otp/request': () => json(202, { sent: true, demoCode: '123456' }),
      'POST /patient-auth/otp/verify': () => {
        signedIn = true;
        return json(200, { accessToken: 't', account: home.routes['GET /patient/me'] });
      },
    });
    await user.type(await screen.findByLabelText('Mobile number'), '9000000201');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText(/123456/)).toBeVisible();
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(callsTo(calls, 'POST /patient-auth/otp/verify')).toHaveLength(1));
    expect(callsTo(calls, 'POST /patient-auth/otp/verify')[0].body).toMatchObject({
      code: '123456',
    });
    expect(await screen.findByLabelText('Hospital code')).toBeVisible();
  });

  it('a wrong code shows the error and stays on the code step', async () => {
    const { user } = await open('patient-home', {
      'POST /patient-auth/refresh': () => apiError(401, 'UNAUTHENTICATED', 'No session'),
      'POST /patient-auth/otp/request': () => json(202, { sent: true }),
      'POST /patient-auth/otp/verify': () =>
        apiError(400, 'INVALID_CODE', 'The code is wrong or has expired'),
    });
    await user.type(await screen.findByLabelText('Mobile number'), '9000000201');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText('The code is wrong or has expired')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Change number' }));
    expect(screen.getByRole('button', { name: 'Send code' })).toBeVisible();
  });
});

describe('my hospitals', () => {
  it('adds a hospital by its code and reports an unknown code', async () => {
    let attempt = 0;
    const clinic = await fixture('patient-clinic'); // joining opens the hospital's page
    const { calls, user } = await open('patient-home', {
      ...clinic.routes,
      'POST /patient/clinics': () =>
        ++attempt === 1
          ? apiError(404, 'NOT_FOUND', 'No hospital with this code')
          : json(201, { code: 'e2e-clinic' }),
    });
    await user.type(await screen.findByLabelText('Hospital code'), 'no-such-code');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('No hospital with this code')).toBeVisible();
    await user.clear(screen.getByLabelText('Hospital code'));
    await user.type(screen.getByLabelText('Hospital code'), 'e2e-clinic');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(callsTo(calls, 'POST /patient/clinics')).toHaveLength(2));
    expect(callsTo(calls, 'POST /patient/clinics')[1].body).toEqual({ code: 'e2e-clinic' });
    expect(await screen.findByRole('heading', { name: 'E2E Clinic' })).toBeVisible();
  });
});

describe('hospital page', () => {
  it('a hospital that left the platform shows history but offers no booking', async () => {
    const fx = await fixture('patient-clinic');
    const page = fx.routes[`GET ${BASE}`];
    await open('patient-clinic', { [`GET ${BASE}`]: { ...page, servicesOpen: false } });
    expect(await screen.findByText(/not taking online bookings/)).toBeVisible();
    expect(await screen.findByRole('tab', { name: 'My appointments' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('tab', { name: 'Book' })).toBeNull();
    expect(screen.queryByLabelText('Doctor')).toBeNull();
  });

  it('books a time for the patient', async () => {
    const { calls, user } = await open('patient-clinic', {
      [`POST ${BASE}/appointments`]: () => json(201, { id: 'a1', token: 3 }),
    });
    expect(await screen.findByRole('heading', { name: 'E2E Clinic' })).toBeVisible();
    const option = await screen.findByRole('option', { name: /Dr\. Asha Doctor/ });
    await user.selectOptions(screen.getByLabelText('Doctor'), option);
    await user.click(await screen.findByRole('button', { name: /^11:15\s?pm$/i }));
    await user.click(screen.getByRole('button', { name: /^Book / }));
    await waitFor(() => expect(callsTo(calls, `POST ${BASE}/appointments`)).toHaveLength(1));
    expect(callsTo(calls, `POST ${BASE}/appointments`)[0].body).toMatchObject({
      slotStart: '2026-11-23T17:45:00.000Z',
    });
  });

  it('cancels an upcoming appointment only after confirming', async () => {
    const fx = await fixture('patient-clinic');
    const recorded = fx.routes[`GET ${BASE}/appointments`].data[0];
    const upcoming = { ...recorded, id: 'a2', status: 'booked', queueStatus: 'booked' };
    const { calls, user } = await open('patient-clinic', {
      [`GET ${BASE}/appointments`]: { data: [upcoming, recorded] },
    });
    await user.click(await screen.findByRole('tab', { name: 'My appointments' }));
    expect(await screen.findByText('Token 2')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Track live queue' })).toBeVisible();

    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(callsTo(calls, `POST ${BASE}/appointments/a2/cancel`)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST ${BASE}/appointments/a2/cancel`)).toHaveLength(1),
    );
    expect(confirm).toHaveBeenCalledWith('Cancel this appointment?');
  });

  it('adds a family member who needs the privacy notice first', async () => {
    const { calls, user } = await open('patient-clinic', {
      [`POST ${BASE}/patients`]: () => json(201, { id: 'p2' }),
    });
    await user.click(await screen.findByRole('tab', { name: 'Family & privacy' }));
    await user.click(screen.getByRole('button', { name: 'Add a family member' }));
    await user.type(screen.getByLabelText('Full name'), 'Anu Patient');
    await user.type(screen.getByLabelText('Date of birth'), '2016-06-01');
    await user.click(screen.getByText('I have read the privacy notice (required)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(calls, `POST ${BASE}/patients`)).toHaveLength(1));
    expect(callsTo(calls, `POST ${BASE}/patients`)[0].body).toMatchObject({
      fullName: 'Anu Patient',
      dateOfBirth: '2016-06-01',
      relationship: 'child',
      privacyNoticeAcknowledged: true,
    });
  });

  it('changes a message consent and sends a privacy request', async () => {
    const fx = await fixture('patient-clinic');
    const id = fx.routes[`GET ${BASE}/me`].patients[0].id;
    const { calls, user } = await open('patient-clinic');
    await user.click(await screen.findByRole('tab', { name: 'Family & privacy' }));
    const priya = (await screen.findByText('Priya Patient')).closest('li');
    expect(within(priya).getByText('Active')).toBeVisible();
    await user.click(within(priya).getByLabelText('Marketing messages'));
    await waitFor(() =>
      expect(callsTo(calls, `POST ${BASE}/patients/${id}/consents`)).toHaveLength(1),
    );

    await user.click(within(priya).getByRole('button', { name: /Ask the hospital/ }));
    await user.selectOptions(screen.getByLabelText('Request type'), 'correction');
    await user.type(screen.getByLabelText('Details'), 'My date of birth is wrong.');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST ${BASE}/patients/${id}/privacy-requests`)[0]?.body).toEqual({
        requestType: 'correction',
        details: 'My date of birth is wrong.',
      }),
    );
    expect(await screen.findByText('Your request was sent to the hospital.')).toBeVisible();
  });
});
