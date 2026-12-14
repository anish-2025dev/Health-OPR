import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { callsTo, fixture, freezeClock, mockApi, renderStaff } from '@/test/harness';

// Patient privacy screen (owner), with responses recorded from the real API: the duplicate pair and
// the privacy request come from the fictional E2E data.

async function open(overrides = {}) {
  const fx = await fixture('privacy');
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}
const goTo = async (user, name) => user.click(await screen.findByRole('tab', { name }));

describe('patient privacy', () => {
  it('authorizes a family member registered online', async () => {
    const { calls, user } = await open({
      'GET /patients/links/pending': {
        data: [
          {
            linkId: 'l1',
            patient: { id: 'p9', fullName: 'Anu Patient', patientNumber: 'P-000009' },
            relationship: 'child',
            phone: '+91 ••••••0201',
            phoneVerified: true,
          },
        ],
      },
    });
    const row = (await screen.findByText('Anu Patient')).closest('li');
    expect(within(row).getByText('OTP verified')).toBeVisible();
    // Authorizing lets the phone owner act for the patient, so it asks first; "No" sends nothing.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await user.click(within(row).getByRole('button', { name: 'Authorize' }));
    expect(confirm).toHaveBeenCalledWith(
      'Authorize +91 ••••••0201 to act for Anu Patient? Do this only after confirming the relationship.',
    );
    expect(callsTo(calls, 'POST /patients/p9/contacts/l1/authorize')).toHaveLength(0);
    confirm.mockReturnValueOnce(true);
    await user.click(within(row).getByRole('button', { name: 'Authorize' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /patients/p9/contacts/l1/authorize')).toHaveLength(1),
    );
  });

  it('says so when no family member is waiting', async () => {
    await open({ 'GET /patients/links/pending': { data: [] } });
    expect(await screen.findByText('Nothing pending.')).toBeVisible();
  });

  it('records a duplicate decision only with a reason', async () => {
    const { fx, calls, user } = await open();
    const flag = fx.routes['GET /privacy/duplicates'].data[0];
    await goTo(user, 'Duplicate review');
    const row = (await screen.findByText(/score 0.9/)).closest('li');
    const prompt = vi
      .spyOn(window, 'prompt')
      .mockReturnValueOnce('')
      .mockReturnValueOnce('Same person, name typed in another order');
    await user.click(
      within(row).getByRole('button', { name: `Keep ${flag.candidate.patientNumber}` }),
    );
    expect(calls.filter((c) => c.key.endsWith('/decide'))).toHaveLength(0); // no reason, no call
    await user.click(
      within(row).getByRole('button', { name: `Keep ${flag.candidate.patientNumber}` }),
    );
    await waitFor(() =>
      expect(callsTo(calls, `POST /privacy/duplicates/${flag.id}/decide`)[0]?.body).toEqual({
        decision: 'duplicate',
        keepPatientId: flag.candidate.id,
        reason: 'Same person, name typed in another order',
      }),
    );
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it('marks a pair as different people', async () => {
    const { fx, calls, user } = await open();
    const flag = fx.routes['GET /privacy/duplicates'].data[0];
    await goTo(user, 'Duplicate review');
    vi.spyOn(window, 'prompt').mockReturnValue('Different fathers’ names');
    await user.click(await screen.findByRole('button', { name: 'Different people' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /privacy/duplicates/${flag.id}/decide`)[0]?.body).toMatchObject({
        decision: 'not_duplicate',
      }),
    );
  });

  it('works a privacy request from start to completion', async () => {
    const { fx, calls, user } = await open();
    const request = fx.routes['GET /privacy/requests'].data[0];
    await goTo(user, 'Privacy requests');
    expect(await screen.findByText(request.details)).toBeVisible();
    // Statuses read as words people use, not database values.
    expect(screen.getByText('Open')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /privacy/requests/${request.id}`)[0]?.body).toEqual({
        status: 'in_progress',
      }),
    );
    vi.spyOn(window, 'prompt').mockReturnValue('Date of birth corrected after checking ID');
    await user.click(screen.getByRole('button', { name: 'Complete' }));
    await waitFor(() =>
      expect(callsTo(calls, `PATCH /privacy/requests/${request.id}`)[1]?.body).toEqual({
        status: 'completed',
        resolution: 'Date of birth corrected after checking ID',
      }),
    );
  });

  it('saves a new notice version as a draft', async () => {
    const { fx, calls, user } = await open();
    const published = fx.routes['GET /privacy/notices'].data[0];
    await goTo(user, 'Privacy notices');
    expect(await screen.findByText(`${published.version} · ${published.title}`)).toBeVisible();
    await user.type(screen.getByLabelText('Version'), 'e2e-2');
    await user.type(screen.getByLabelText('Title'), 'Privacy notice v2');
    await user.type(screen.getByLabelText('Notice text'), 'Placeholder text for tests only.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /privacy/notices')[0]?.body).toMatchObject({
        version: 'e2e-2',
        title: 'Privacy notice v2',
      }),
    );
  });

  it('publishes or deletes a draft notice', async () => {
    const fx = await fixture('privacy');
    const published = fx.routes['GET /privacy/notices'].data[0];
    const draft = { ...published, id: 'n2', version: 'e2e-2', status: 'draft', publishedAt: null };
    const { calls, user } = await open({ 'GET /privacy/notices': { data: [draft, published] } });
    await goTo(user, 'Privacy notices');
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(callsTo(calls, 'POST /privacy/notices/n2/publish')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo(calls, 'DELETE /privacy/notices/n2')).toHaveLength(1));
  });

  it('shows the clinic QR page and saves the matching settings', async () => {
    const { calls, user } = await open();
    await goTo(user, 'Clinic QR page');
    expect(await screen.findByRole('button', { name: 'Copy link' })).toBeVisible();
    await goTo(user, 'Matching settings');
    const threshold = await screen.findByLabelText('Name similarity threshold');
    await user.clear(threshold);
    await user.type(threshold, '0.9');
    await user.click(screen.getByText(/Only flag when the date of birth also matches/));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo(calls, 'PUT /privacy/settings')).toHaveLength(1));
    expect(await screen.findByText('Saved.')).toBeVisible();
  });
});
