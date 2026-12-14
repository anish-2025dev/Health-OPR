import { screen, waitFor, within } from '@testing-library/react';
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

// Payroll screens with responses recorded from the real API (fictional E2E data): runs, one run in
// each state, salaries and set-up. Each test checks what the screen sends back to the API.

async function open(name, overrides = {}) {
  const fx = await fixture(name);
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { fx, calls, user: userEvent.setup() };
}

/** The recorded run (approved) with other fields replaced, under its own route. */
async function runIn(state) {
  const fx = await fixture('payroll-run');
  const key = Object.keys(fx.routes).find((k) => k.startsWith('GET /payroll/runs/'));
  const run = { ...fx.routes[key], approvedAt: null, approvedBy: null, ...state };
  return { key, run, id: run.id };
}

describe('payroll runs', () => {
  it('lists runs and creates one for a month', async () => {
    const { run } = await runIn({ status: 'draft', calculatedAt: null, id: 'new-run' });
    const { calls, user } = await open('payroll-runs', {
      'POST /payroll/runs': () => json(201, { id: 'new-run' }),
      // Creating a run opens it.
      'GET /payroll/runs/new-run': run,
    });
    expect(await screen.findByRole('heading', { name: /Payroll/, level: 1 })).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Month'));
    await user.type(screen.getByLabelText('Month'), '2026-09');
    await user.click(screen.getByRole('button', { name: 'Create run' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/runs')).toHaveLength(1));
    expect(callsTo(calls, 'POST /payroll/runs')[0].body).toEqual({ month: '2026-09' });
    expect(await screen.findByRole('button', { name: 'Calculate' })).toBeVisible();
  });

  it('the owner chooses the whole organization or one branch', async () => {
    const branches = { data: [{ id: 'b-east', name: 'East Wing' }] };
    const { calls, user } = await open('payroll-runs', {
      'GET /branches': branches,
      'POST /payroll/runs': () => json(201, { id: 'new-run' }),
      'GET /payroll/runs/new-run': (await runIn({ status: 'draft', id: 'new-run' })).run,
    });
    const select = await screen.findByLabelText('For');
    expect(within(select).getByRole('option', { name: 'Whole organization' })).toBeVisible();
    await user.selectOptions(select, 'b-east');
    await user.click(screen.getByRole('button', { name: 'Create run' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/runs')).toHaveLength(1));
    expect(callsTo(calls, 'POST /payroll/runs')[0].body).toMatchObject({ branchId: 'b-east' });
  });

  it('a payroll manager is offered only their branches, never the whole organization', async () => {
    const fx = await fixture('payroll-runs');
    const me = fx.routes['GET /auth/me'];
    const { calls, user } = await open('payroll-runs', {
      'GET /auth/me': {
        ...me,
        roles: [{ role: 'payroll_manager', branchId: 'b-east', label: 'Payroll manager' }],
        payrollBranchIds: ['b-east', 'b-west'],
      },
      'GET /branches': {
        data: [
          { id: 'b-east', name: 'East Wing' },
          { id: 'b-west', name: 'West Wing' },
          { id: 'b-north', name: 'North Wing' },
        ],
      },
      'POST /payroll/runs': () => json(201, { id: 'new-run' }),
      'GET /payroll/runs/new-run': (await runIn({ status: 'draft', id: 'new-run' })).run,
    });
    const select = await screen.findByLabelText('For');
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['East Wing', 'West Wing']);
    await user.click(screen.getByRole('button', { name: 'Create run' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/runs')).toHaveLength(1));
    expect(callsTo(calls, 'POST /payroll/runs')[0].body).toMatchObject({ branchId: 'b-east' });
  });

  it('shows the API error when the month already has a run', async () => {
    const { user } = await open('payroll-runs', {
      'POST /payroll/runs': () =>
        apiError(409, 'RUN_EXISTS', 'A payroll run already exists for this month'),
    });
    await user.click(await screen.findByRole('button', { name: 'Create run' }));
    expect(await screen.findByText('A payroll run already exists for this month')).toBeVisible();
  });
});

describe('one payroll run', () => {
  it('an approved run is locked and records payments for selected employees', async () => {
    const { fx, calls, user } = await open('payroll-run');
    expect(await screen.findByText(/This payroll can no longer change/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Calculate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete run' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Download all payslips (ZIP)' })).toBeVisible();

    await user.click(screen.getByLabelText('Select Esha Employee'));
    await user.type(screen.getByLabelText('Bank reference (optional)'), 'UTR-TEST-1');
    await user.click(screen.getByRole('button', { name: 'Mark paid' }));
    const id = fx.path.split('/').pop();
    await waitFor(() =>
      expect(callsTo(calls, `POST /payroll/runs/${id}/payments`)).toHaveLength(1),
    );
    const body = callsTo(calls, `POST /payroll/runs/${id}/payments`)[0].body;
    expect(body).toMatchObject({ status: 'paid', reference: 'UTR-TEST-1' });
    expect(body.itemIds).toHaveLength(1);
  });

  it('explains loss of pay for days before the employee was added (owner decision 2026-12-14)', async () => {
    const fx = await fixture('payroll-run');
    const key = Object.keys(fx.routes).find((k) => k.startsWith('GET /payroll/runs/'));
    const run = fx.routes[key];
    const [item, ...rest] = run.items;
    const user = userEvent.setup();
    await open('payroll-run', {
      [key]: {
        ...run,
        items: [
          {
            ...item,
            metrics: { ...item.metrics, lopDays: 10, absentDays: 0, notRecordedDays: 10 },
          },
          ...rest,
        ],
      },
    });
    await user.click(await screen.findByRole('button', { name: item.employee.fullName }));
    expect(
      await screen.findByText('Not recorded (before they were added): 10'),
    ).toBeInTheDocument();
  });

  it('approving before the period ends says later attendance is still recorded (owner decision 2026-12-14)', async () => {
    const { key, run } = await runIn({
      status: 'calculated',
      warnings: [
        {
          code: 'PERIOD_NOT_ENDED',
          message: 'This period has not ended; attendance may still change',
        },
      ],
    });
    const { user } = await open('payroll-run', { [key]: run });
    expect(await screen.findByText('Check before approving:')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Approve payroll' }));
    expect(screen.getByText(/from today they are still recorded/)).toBeVisible();
  });

  it('an approved run no longer says "Check before approving"', async () => {
    const { key, run } = await runIn({
      status: 'approved',
      approvedAt: '2026-12-14T06:00:00Z',
      approvedBy: 'Rhea Owner',
      warnings: [{ code: 'PERIOD_NOT_ENDED', message: 'This period has not ended' }],
    });
    await open('payroll-run', { [key]: run });
    expect(await screen.findByText(/This payroll can no longer change/)).toBeVisible();
    expect(screen.queryByText('Check before approving:')).toBeNull();
  });

  it("downloads one employee's payslip from an approved run", async () => {
    const { fx, calls, user } = await open('payroll-run');
    const id = fx.path.split('/').pop();
    await user.click(
      await screen.findByRole('button', { name: 'Download payslip for Esha Employee' }),
    );
    await waitFor(() =>
      expect(
        calls.some((c) => /^GET \/payroll\/runs\/.+\/items\/.+\/payslip\.pdf$/.test(c.key)),
      ).toBe(true),
    );
    expect(calls.find((c) => c.key.endsWith('payslip.pdf')).key).toContain(id);
  });

  it('a calculated run says payslips come after approval', async () => {
    const { key, run } = await runIn({ status: 'calculated' });
    await open('payroll-run', { [key]: run });
    expect(
      await screen.findByText(
        'Payslips can be downloaded, one by one or all together, once this payroll is approved.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Download payslip for/ })).toBeNull();
  });

  it('a calculated run asks for confirmation before approval', async () => {
    const { key, run, id } = await runIn({ status: 'calculated' });
    const { calls, user } = await open('payroll-run', {
      [key]: run,
      [`POST /payroll/runs/${id}/approve`]: () => json(200, { ...run, status: 'approved' }),
    });
    await user.click(await screen.findByRole('button', { name: 'Approve payroll' }));
    expect(
      screen.getByText(/After approval\s+nothing in this payroll can be changed/),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(callsTo(calls, `POST /payroll/runs/${id}/approve`)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Approve payroll' }));
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /payroll/runs/${id}/approve`)[0]?.body).toEqual({
        confirm: true,
      }),
    );
  });

  it('a draft run is calculated, adjusted and can be deleted', async () => {
    const { key, run, id } = await runIn({ status: 'draft', calculatedAt: null });
    const employees = (await fixture('employees')).routes['GET /hr/employees'];
    const { calls, user } = await open('payroll-run', {
      [key]: run,
      'GET /hr/employees': employees,
    });
    await user.click(await screen.findByRole('button', { name: 'Calculate' }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /payroll/runs/${id}/calculate`)).toHaveLength(1),
    );

    await user.click(screen.getByRole('button', { name: 'Add adjustment' }));
    const form = screen.getByLabelText('Label on payslip').closest('form');
    const esha = within(form)
      .getByLabelText('Employee')
      .querySelector('option:not([value=""])').value;
    await user.selectOptions(within(form).getByLabelText('Employee'), esha);
    await user.selectOptions(within(form).getByLabelText('Type'), 'deduction');
    await user.type(within(form).getByLabelText('Label on payslip'), 'Uniform');
    await user.type(within(form).getByLabelText('Amount (₹)'), '250');
    await user.type(within(form).getByLabelText('Reason (audit)'), 'New uniform issued');
    await user.click(within(form).getByRole('button', { name: /Add|Save/ }));
    await waitFor(() =>
      expect(callsTo(calls, `POST /payroll/runs/${id}/adjustments`)[0]?.body).toMatchObject({
        employeeId: esha,
        kind: 'deduction',
        label: 'Uniform',
        amount: '250',
        reason: 'New uniform issued',
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Delete run' }));
    await waitFor(() => expect(callsTo(calls, `DELETE /payroll/runs/${id}`)).toHaveLength(1));
  });
});

describe('salaries and set-up', () => {
  it('revises a salary from a date', async () => {
    const { calls, user } = await open('payroll-salaries');
    const row = (await screen.findByText('Esha Employee')).closest('tr');
    expect(within(row).getByText('01 Jan 2025')).toBeInTheDocument(); // since 2025-01-01
    await user.click(within(row).getByRole('button', { name: 'Revise' }));
    const amount = screen.getByLabelText('Basic (earning) ₹/month');
    await user.clear(amount);
    await user.type(amount, '19500');
    await user.type(screen.getByLabelText('Effective from'), '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Save salary' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/structures')).toHaveLength(1));
    const body = callsTo(calls, 'POST /payroll/structures')[0].body;
    expect(body).toMatchObject({ effectiveFrom: '2026-12-01' });
    expect(JSON.stringify(body.lines)).toContain('19500');
  });

  it('changes the day-rate basis and adds a component and a pay rule', async () => {
    const { calls, user } = await open('payroll-setup');
    await user.selectOptions(await screen.findByLabelText('Day rate basis'), 'working_days');
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    await waitFor(() =>
      expect(callsTo(calls, 'PUT /payroll/settings')[0]?.body).toMatchObject({
        dayRateBasis: 'working_days',
      }),
    );
    expect(await screen.findByText('Payroll settings saved.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add component' }));
    await user.type(screen.getByLabelText('Name'), 'Medical allowance');
    await user.type(screen.getByLabelText('Code'), 'MED');
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /payroll/components')[0]?.body).toMatchObject({
        name: 'Medical allowance',
        code: 'MED',
      }),
    );
    expect(await screen.findByText('Medical allowance: component added.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    await user.type(screen.getByLabelText('Name'), 'Staff canteen');
    await user.type(screen.getByLabelText('Code'), 'CANTEEN');
    await user.type(screen.getByLabelText('Amount (₹)'), '300');
    await user.type(screen.getByLabelText('From'), '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /payroll/policies')[0]?.body).toMatchObject({
        name: 'Staff canteen',
        code: 'CANTEEN',
        amount: '300',
      }),
    );
    expect(await screen.findByText('Staff canteen: rule added.')).toBeInTheDocument();
  });

  it('says loan and advance repayments are automatic, so no rule doubles them', async () => {
    await open('payroll-setup');
    expect(
      await screen.findByText(
        /repayments of approved loans and salary advances are applied automatically/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/salary advance recovery in instalments/)).toBeNull();
  });

  it('a branch payroll manager reads the organization-wide setup but cannot change it', async () => {
    const fx = await fixture('payroll-setup');
    const me = fx.routes['GET /auth/me'];
    await open('payroll-setup', {
      'GET /auth/me': {
        ...me,
        roles: [{ role: 'payroll_manager', branchId: 'b-east', label: 'Payroll manager' }],
        payrollBranchIds: ['b-east'],
      },
    });
    expect(
      await screen.findByText(/These settings apply to the whole organization/),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Day rate basis')).toBeDisabled();
    expect(await screen.findByRole('heading', { name: 'Salary components' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add component' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
  });

  it('shows the employee their payslips', async () => {
    await open('my-payslips');
    expect(await screen.findByText(/Net pay/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('button', { name: 'Hide details' })).toBeVisible();
  });
});
