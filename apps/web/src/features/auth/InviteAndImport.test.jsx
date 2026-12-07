import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  callsTo,
  fixture,
  freezeClock,
  json,
  mockApi,
  renderStaff,
} from '@/test/harness';

describe('invite link', () => {
  it('sets a password with a valid one-time link', async () => {
    const calls = mockApi({
      'POST /auth/refresh': () => apiError(401, 'UNAUTHENTICATED', 'No session'),
      'GET /auth/invite/tok-1': {
        email: 'owner@example.test',
        fullName: 'Neha Newowner',
        organization: { name: 'Test Hospital' },
      },
      'POST /auth/invite/accept': () => json(200, { accessToken: 't', expiresIn: 900 }),
    });
    renderStaff('/invite?token=tok-1');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New password'), 'Long-Enough-Passw0rd');
    await user.type(screen.getByLabelText('Repeat password'), 'Different-Passw0rd');
    expect(screen.getByRole('button', { name: 'Save and sign in' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Repeat password'));
    await user.type(screen.getByLabelText('Repeat password'), 'Long-Enough-Passw0rd');
    await user.click(screen.getByRole('button', { name: 'Save and sign in' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /auth/invite/accept')[0]?.body).toEqual({
        token: 'tok-1',
        password: 'Long-Enough-Passw0rd',
      }),
    );
  });

  it('explains an expired or used link', async () => {
    mockApi({
      'POST /auth/refresh': () => apiError(401, 'UNAUTHENTICATED', 'No session'),
      'GET /auth/invite/used': () =>
        apiError(404, 'INVITE_INVALID', 'This link has expired or was already used'),
    });
    renderStaff('/invite?token=used');
    expect(await screen.findByText('This link has expired or was already used')).toBeVisible();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });
});

describe('bulk employee upload', () => {
  const csv = [
    'Employee ID,Full name,Mobile,Email,Branch code,Department,Designation,Shift,Reports to,Joining date,Employment type,Weekly off,Emergency contact name,Emergency contact phone',
    ',Test Person,9000000555,,MAIN,Nursing,Staff Nurse,,,01-04-2025,Full time,Sun,,',
  ].join('\n');

  async function upload(user) {
    const input = document.querySelector('input[type=file]');
    const file = new File([csv], 'employees.csv', { type: 'text/csv' });
    await user.upload(input, file);
  }

  it('checks the file first, then imports it', async () => {
    const fx = await fixture('employees-import');
    freezeClock(fx.recordedAt);
    const row = { line: 2, fullName: 'Test Person', mobile: '9000000555', errors: [] };
    const calls = mockApi({
      ...fx.routes,
      'POST /hr/employees/import': ({ body }) =>
        body.dryRun
          ? json(200, { errorCount: 0, rows: [row], unknownHeaders: [] })
          : json(200, { imported: 1, created: { departments: 1, designations: 1 } }),
    });
    renderStaff(fx.path);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Upload employees' });
    await upload(user);
    await user.click(await screen.findByRole('button', { name: 'Check file' }));
    expect(
      await screen.findByText('All rows look correct. Click Import to add them.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Import 1 employees' }));
    expect(await screen.findByText(/1 employees added/)).toBeVisible();
    const sent = callsTo(calls, 'POST /hr/employees/import');
    expect(sent.map((c) => c.body.dryRun)).toEqual([true, false]);
    expect(sent[0].body.rows[0]).toMatchObject({
      'Full name': 'Test Person',
      Mobile: '9000000555',
    });
  });

  it('lists the rows that need fixing and does not import', async () => {
    const fx = await fixture('employees-import');
    freezeClock(fx.recordedAt);
    const calls = mockApi({
      ...fx.routes,
      'POST /hr/employees/import': () =>
        json(200, {
          errorCount: 1,
          unknownHeaders: ['Blood group'],
          rows: [
            {
              line: 2,
              fullName: 'Test Person',
              mobile: '9000000555',
              errors: ['Mobile already used'],
            },
          ],
        }),
    });
    renderStaff(fx.path);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Upload employees' });
    await upload(user);
    await user.click(await screen.findByRole('button', { name: 'Check file' }));
    expect(await screen.findByText('Mobile already used')).toBeVisible();
    expect(screen.getByText(/1 row\(s\) need fixing/)).toBeVisible();
    expect(screen.getByText('Ignored columns: Blood group')).toBeVisible();
    expect(callsTo(calls, 'POST /hr/employees/import')).toHaveLength(1);
  });

  it('rejects an empty file before calling the API', async () => {
    const fx = await fixture('employees-import');
    const calls = mockApi(fx.routes);
    renderStaff(fx.path);
    await screen.findByRole('heading', { name: 'Upload employees' });
    const input = document.querySelector('input[type=file]');
    fireEvent.change(input, {
      target: { files: [new File([csv.split('\n')[0]], 'empty.csv', { type: 'text/csv' })] },
    });
    expect(await screen.findByText('The file has no rows under the header row.')).toBeVisible();
    expect(callsTo(calls, 'POST /hr/employees/import')).toHaveLength(0);
  });
});
