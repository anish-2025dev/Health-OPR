import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { inrPaise, paiseToRupees, rupeesToPaise } from '@/lib/money';
import {
  Badge,
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui';
import { fmtDate } from '@/features/attendance/format';
import { Toast } from '@/components/overlays';
import { plural } from '@/lib/format';

const TYPE_LABEL = { loan: 'Employee loan', salary_advance: 'Salary advance' };
const PAYOUT_LABEL = {
  awaiting_payment: 'Waiting for payment',
  scheduled: 'Payment scheduled',
  paid: 'Paid',
};
const PAYOUT_TONE = { awaiting_payment: 'amber', scheduled: 'brand', paid: 'green' };

/** "2026-02-01" -> "February 2026". */
const monthName = (d) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '';

/** Payout and repayment status of an approved loan or advance (employee and HR views). */
export function PaymentLine({ claim }) {
  const p = claim.payment;
  if (!p) return null;
  return (
    <span className="block text-xs text-ink-600">
      {p.status === 'paid'
        ? `Paid on ${fmtDate(p.paidOn)}${p.reference ? ` (ref. ${p.reference})` : ''}`
        : p.status === 'scheduled'
          ? `Payment expected on ${fmtDate(p.expectedDate)}`
          : 'Approved, waiting for payment'}
      {claim.instalmentAmount &&
        ` · ${inrPaise(claim.instalmentAmount)} a month from salary for ${plural(claim.approvedMonths, 'month')}${
          p.repaymentStartsOn ? `, starting ${monthName(p.repaymentStartsOn)}` : ''
        }`}
    </span>
  );
}

function OptionRow({ id, label, value, onChange, disabled }) {
  const limitPaise = value.hrLimit === '' ? null : rupeesToPaise(value.hrLimit);
  return (
    <div className="grid items-end gap-3 sm:grid-cols-3">
      <Field label={label} htmlFor={`${id}-on`}>
        <Select
          id={`${id}-on`}
          value={value.enabled ? 'on' : 'off'}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.value === 'on' })}
        >
          <option value="off">Off: employees cannot request</option>
          <option value="on">On</option>
        </Select>
      </Field>
      <Field
        label="Most HR can approve (₹)"
        htmlFor={`${id}-limit`}
        error={
          limitPaise === null && value.hrLimit !== '' ? 'Enter an amount like 50000' : undefined
        }
      >
        <Input
          id={`${id}-limit`}
          inputMode="decimal"
          disabled={disabled}
          value={value.hrLimit}
          onChange={(e) => onChange({ ...value, hrLimit: e.target.value })}
        />
      </Field>
    </div>
  );
}

const toForm = (o) => ({ enabled: o.enabled, hrLimit: paiseToRupees(o.hrLimit) ?? '' });
const toBody = (f) => ({
  enabled: f.enabled,
  hrLimit: f.hrLimit === '' ? null : rupeesToPaise(f.hrLimit),
});

/** Owner: switch loans and salary advances on or off and set HR's approval limits. */
export function LoanSettingsCard() {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['claims', 'loan-settings'],
    queryFn: () => apiFetch('/hr/claims/loan-settings'),
  });
  const [form, setForm] = useState(null);
  const current =
    form ??
    (settings.data && {
      loans: toForm(settings.data.loans),
      advances: toForm(settings.data.advances),
    });
  const save = useMutation({
    mutationFn: () =>
      apiFetch('/hr/claims/loan-settings', {
        method: 'PUT',
        body: { loans: toBody(current.loans), advances: toBody(current.advances) },
      }),
    onSuccess: () => {
      setForm(null);
      qc.invalidateQueries({ queryKey: ['claims', 'loan-settings'] });
    },
  });
  if (settings.isPending) return <Spinner />;
  if (settings.error) return <ErrorMessage error={settings.error} />;
  const canChange = settings.data.canChange;
  const invalid = ['loans', 'advances'].some(
    (k) =>
      (current[k].hrLimit !== '' && rupeesToPaise(current[k].hrLimit) === null) ||
      (current[k].enabled && !(Number(rupeesToPaise(current[k].hrLimit) ?? 0) > 0)),
  );
  return (
    <Card title="Loans and salary advances">
      <div className="space-y-4">
        <OptionRow
          id="ls-loans"
          label="Employee loans"
          value={current.loans}
          disabled={!canChange}
          onChange={(v) => setForm({ ...current, loans: v })}
        />
        <OptionRow
          id="ls-adv"
          label="Salary advances"
          value={current.advances}
          disabled={!canChange}
          onChange={(v) => setForm({ ...current, advances: v })}
        />
        <p className="text-xs text-ink-500">
          HR approves requests up to these amounts; the owner approves larger ones. Changes apply to
          new approvals only: loans already approved keep their terms.
          {!canChange && ' Only an organization owner can change these settings.'}
        </p>
        <ErrorMessage error={save.error} />
        {canChange && (
          <Button disabled={!form || invalid || save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        )}
      </div>
    </Card>
  );
}

function PayoutForm({ row, onSaved }) {
  const qc = useQueryClient();
  const [expected, setExpected] = useState(row.expectedPaymentDate ?? '');
  const [paidOn, setPaidOn] = useState('');
  const [reference, setReference] = useState('');
  const record = useMutation({
    mutationFn: (body) => apiFetch(`/hr/claims/${row.id}/payout`, { method: 'POST', body }),
    onSuccess: (_, body) => {
      const who = row.employee.fullName;
      onSaved(
        body.paidOn
          ? `Payment recorded: ${inrPaise(row.approvedAmount)} to ${who}.`
          : `Expected payment date saved for ${who}.`,
      );
      qc.invalidateQueries({ queryKey: ['claims', 'payouts'] });
    },
  });
  return (
    <div className="mt-3 grid gap-3 rounded-xl bg-sunk p-3 sm:grid-cols-4">
      <Field label="Expected payment date" htmlFor={`exp-${row.id}`}>
        <Input
          id={`exp-${row.id}`}
          type="date"
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
        />
      </Field>
      <div className="flex items-end">
        <Button
          size="sm"
          variant="secondary"
          disabled={!expected || record.isPending}
          onClick={() => record.mutate({ expectedPaymentDate: expected })}
        >
          Save date
        </Button>
      </div>
      <Field label="Paid on" htmlFor={`paid-${row.id}`}>
        <Input
          id={`paid-${row.id}`}
          type="date"
          value={paidOn}
          onChange={(e) => setPaidOn(e.target.value)}
        />
      </Field>
      <Field label="Bank reference" htmlFor={`ref-${row.id}`}>
        <Input
          id={`ref-${row.id}`}
          value={reference}
          maxLength={100}
          onChange={(e) => setReference(e.target.value)}
        />
      </Field>
      <div className="sm:col-span-4">
        <Button
          size="sm"
          disabled={!paidOn || reference.trim().length < 2 || record.isPending}
          onClick={() => {
            if (
              window.confirm(
                'Record this payment? It cannot be changed afterwards, and salary deductions start next month.',
              )
            )
              record.mutate({ paidOn, reference: reference.trim() });
          }}
        >
          Record payment
        </Button>
        <ErrorMessage error={record.error} />
      </div>
    </div>
  );
}

const EMPTY_PAYOUTS = {
  open: 'Nothing waiting for payment.',
  paid: 'No payments recorded yet.',
  all: 'No approved loans or salary advances yet.',
};

/** Finance: approved loans and advances to pay out (OD-8). Suntek never moves money. */
export function LoanPayoutsPage() {
  const [status, setStatus] = useState('open');
  const [open, setOpen] = useState(null);
  const [toast, setToast] = useState('');
  const list = useQuery({
    queryKey: ['claims', 'payouts', status],
    queryFn: () => apiFetch(`/hr/claims/payouts?status=${status}`),
  });
  return (
    <>
      <PageHeader
        title="Loan payouts"
        description="Loans and salary advances approved by HR. Record when the money will be paid, then the payment itself. Repayment is deducted from salary automatically from the next month."
      />
      <Card>
        <div className="mb-3 max-w-xs">
          <Field label="Show" htmlFor="po-status">
            <Select id="po-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">To be paid</option>
              <option value="paid">Paid</option>
              <option value="all">All</option>
            </Select>
          </Field>
        </div>
        {list.isPending && <Spinner />}
        <ErrorMessage error={list.error} />
        {list.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">{EMPTY_PAYOUTS[status]}</p>
        )}
        <ul className="divide-y divide-ink-100 text-sm">
          {list.data?.data.map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span>
                  <span className="font-medium">{r.employee.fullName}</span>{' '}
                  <span className="text-xs text-ink-500">{r.employee.employeeNumber}</span>
                  <span className="block">
                    {TYPE_LABEL[r.claimType]} · {inrPaise(r.approvedAmount)} ·{' '}
                    {inrPaise(r.instalmentAmount)} a month for {plural(r.approvedMonths, 'month')}
                  </span>
                  <span className="block text-xs text-ink-500">
                    Approved by {r.approvedBy} on {fmtDate(String(r.approvedAt).slice(0, 10))}
                    {r.expectedPaymentDate && ` · expected ${fmtDate(r.expectedPaymentDate)}`}
                    {r.paidOn &&
                      ` · paid ${fmtDate(r.paidOn)} (ref. ${r.reference}) · deductions from ${monthName(r.repaymentStartsOn)}`}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={PAYOUT_TONE[r.status]}>{PAYOUT_LABEL[r.status]}</Badge>
                  {r.status !== 'paid' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setOpen(open === r.id ? null : r.id)}
                    >
                      {open === r.id ? 'Close' : 'Payment details'}
                    </Button>
                  )}
                </span>
              </div>
              {open === r.id && <PayoutForm row={r} onSaved={setToast} />}
            </li>
          ))}
        </ul>
      </Card>
      <Toast message={toast} onClose={() => setToast('')} />
    </>
  );
}
