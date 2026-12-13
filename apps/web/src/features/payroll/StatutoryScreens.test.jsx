import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { callsTo, fixture, freezeClock, mockApi, renderStaff } from '@/test/harness';

// Statutory rules screen. The numbers typed here are arbitrary test values, NOT statutory rates:
// real rates are entered and approved by each organization's payroll adviser (ADR 0007).

const config = {
  employeeRatePercent: '1.11',
  employerRatePercent: '2.22',
  wageComponentCodes: ['BASIC'],
  wageCeiling: null,
  rounding: 'nearest_rupee',
};
const rule = (over) => ({
  id: 'rule-1',
  ruleType: 'epf',
  jurisdiction: 'IN',
  effectiveFrom: '2026-04-01',
  effectiveTo: null,
  sourceReference: 'Test reference only',
  approvalStatus: 'draft',
  approvedBy: null,
  config,
  ...over,
});

async function open(overrides = {}) {
  const fx = await fixture('payroll-statutory');
  freezeClock(fx.recordedAt);
  const calls = mockApi({ ...fx.routes, ...overrides });
  renderStaff(fx.path);
  return { calls, user: userEvent.setup() };
}

describe('statutory rules', () => {
  it('saves a new EPF rule version as a draft with the typed values', async () => {
    const { calls, user } = await open();
    await user.click(await screen.findByRole('button', { name: 'New rule version' }));
    expect(screen.getByText(/Suntek does not\s+supply statutory rates/)).toBeVisible();
    await user.type(screen.getByLabelText('Effective from'), '2026-04-01');
    await user.type(screen.getByLabelText('Source reference'), 'Test reference only');
    await user.type(screen.getByLabelText('Employee rate (%)'), '1.11');
    await user.type(screen.getByLabelText('Employer rate (%)'), '2.22');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/statutory/rules')).toHaveLength(1));
    expect(callsTo(calls, 'POST /payroll/statutory/rules')[0].body).toEqual({
      ruleType: 'epf',
      jurisdiction: 'IN',
      effectiveFrom: '2026-04-01',
      sourceReference: 'Test reference only',
      config,
    });
  });

  it('a state rule (professional tax) uses the state code and slab lines', async () => {
    const { calls, user } = await open();
    await user.click(await screen.findByRole('button', { name: 'New rule version' }));
    await user.selectOptions(screen.getByLabelText('Rule'), 'professional_tax');
    await user.type(screen.getByLabelText('State code'), 'ka');
    await user.type(screen.getByLabelText('Effective from'), '2026-04-01');
    await user.type(screen.getByLabelText('Source reference'), 'Test reference only');
    await user.type(screen.getByLabelText('Slabs on monthly gross'), '0-9999.99:0; 10000-:111');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(callsTo(calls, 'POST /payroll/statutory/rules')).toHaveLength(1));
    const body = callsTo(calls, 'POST /payroll/statutory/rules')[0].body;
    expect(body.ruleType).toBe('professional_tax');
    expect(body.jurisdiction).toBe('KA');
    expect(body.config.slabs).toHaveLength(2);
    expect(body.config.slabs[1]).toMatchObject({ toGross: null });
  });

  it('a draft can be approved or deleted; an approved rule can be ended', async () => {
    const { calls, user } = await open({
      'GET /payroll/statutory/rules': {
        data: [
          rule(),
          rule({ id: 'rule-2', approvalStatus: 'approved', approvedBy: 'Olivia Owner' }),
        ],
      },
    });
    const items = await screen.findAllByText(/source: Test reference only/);
    const draft = items[0].closest('li');
    const approved = items[1].closest('li');
    expect(within(draft).getByText(/Employee 1.11%, employer 2.22% of BASIC/)).toBeVisible();

    await user.click(within(draft).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /payroll/statutory/rules/rule-1/approve')).toHaveLength(1),
    );
    await user.click(within(draft).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(callsTo(calls, 'DELETE /payroll/statutory/rules/rule-1')).toHaveLength(1),
    );

    await user.click(within(approved).getByRole('button', { name: 'End on…' }));
    await user.type(within(approved).getByLabelText('End date'), '2027-03-31');
    await user.click(within(approved).getByRole('button', { name: 'End rule' }));
    await waitFor(() =>
      expect(callsTo(calls, 'POST /payroll/statutory/rules/rule-2/end')[0]?.body).toEqual({
        effectiveTo: '2027-03-31',
      }),
    );
  });

  it("changes an employee's statutory settings", async () => {
    const { calls, user } = await open();
    const pf = await screen.findByLabelText('pfApplicable Esha Employee');
    await user.click(pf);
    await user.type(screen.getByLabelText('TDS Esha Employee'), '100');
    const row = pf.closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key.startsWith('PUT /payroll/statutory/employees/'))).toBe(true),
    );
    const body = calls.find((c) => c.key.startsWith('PUT /payroll/statutory/employees/')).body;
    expect(typeof body.pfApplicable).toBe('boolean');
  });
});
