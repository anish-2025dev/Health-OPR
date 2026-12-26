import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';
import {
  Alert,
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
import { formatDateTime, plural } from '@/lib/format';
import { inrPaise, inrRupees, paiseToRupees, rupeesToPaise } from '@/lib/money';
import { useShowMore } from '@/lib/use-show-more';
import { ShowMoreButton } from '@/components/ShowMore';
import {
  BILL_STATUS,
  CATEGORY,
  MANUAL_PAYMENT_METHOD,
  PAYMENT_METHOD,
  billingApi,
  newRequestKey,
} from './billing-api';

/** What the signed-in person may do here. The API enforces every rule; this only hides actions. */
function useBillingAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    auth,
    canManage: auth.can('billing.manage') && writable,
    canPay: auth.can('billing.pay') && writable,
  };
}

const StatusBadge = ({ status }) => (
  <Badge tone={BILL_STATUS[status]?.tone}>{BILL_STATUS[status]?.label ?? status}</Badge>
);

/** "1500.5" typed by a person -> "1500.50", or null when it is not an amount (negative allowed). */
function normalizeAmount(value, { allowNegative = false } = {}) {
  const s = String(value ?? '').trim();
  const negative = allowNegative && s.startsWith('-');
  const paise = rupeesToPaise(negative ? s.slice(1) : s);
  if (paise === null) return null;
  return `${negative ? '-' : ''}${paiseToRupees(paise)}`;
}

// ---------------------------------------------------------------------------------- list
/** Billing & payments (HMS P3): the bills list with filters, and a new bill for a patient. */
/**
 * One line over the bills list: how many of each status and the balance due, so the desk sees
 * its open work without reading every row (review 2026-12-15). Money is added in paise.
 */
function billsSummary(bills) {
  const count = (status) => bills.filter((b) => b.status === status).length;
  const due = bills.reduce((sum, b) => sum + BigInt(rupeesToPaise(b.balanceAmount) ?? 0), 0n);
  return [
    plural(bills.length, 'bill'),
    count('draft') && plural(count('draft'), 'draft'),
    count('finalized') && `${count('finalized')} unpaid`,
    count('partially_paid') && `${count('partially_paid')} part paid`,
    due > 0n && `${inrPaise(String(due))} due`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function BillingPage() {
  const { canManage } = useBillingAccess();
  const [params] = useSearchParams();
  const initialQ = params.get('q') ?? '';
  const [status, setStatus] = useState(initialQ ? 'all' : 'open');
  const [term, setTerm] = useState(initialQ);
  const [newOpen, setNewOpen] = useState(false);
  const q = term.trim().length >= 2 ? term.trim() : '';
  const bills = useQuery({
    queryKey: ['billing', 'bills', status, q],
    queryFn: () => billingApi.bills({ status, q }),
  });
  const summary = useQuery({
    queryKey: ['billing', 'summary'],
    queryFn: () => billingApi.summary(),
    retry: false,
  });
  const list = useShowMore(bills.data?.data);
  return (
    <>
      <PageHeader
        title="Billing & payments"
        description="Patient bills, payments and the tax rules they use."
        actions={
          <span className="flex flex-wrap gap-2">
            <Link
              to="/billing/tax-rules"
              className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:underline"
            >
              Tax rules
            </Link>
            {canManage && <Button onClick={() => setNewOpen(true)}>New bill</Button>}
          </span>
        }
      />
      {summary.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-4">
          <Card title="Paid">
            <p className="text-2xl font-bold">{inrPaise(summary.data.paidPaise)}</p>
          </Card>
          <Card title="Outstanding">
            <p className="text-2xl font-bold">{inrPaise(summary.data.outstandingPaise)}</p>
            <p className="text-xs text-ink-500">
              {plural(summary.data.outstandingBills, 'unpaid bill')}
            </p>
          </Card>
          <Card title="Open drafts">
            <p className="text-2xl font-bold">{summary.data.draftBills}</p>
          </Card>
          <Card title="Refunded">
            <p className="text-2xl font-bold">{inrPaise(summary.data.refundedPaise)}</p>
          </Card>
        </div>
      )}
      {newOpen && canManage && (
        <div className="mb-6">
          <NewBillForm onClose={() => setNewOpen(false)} />
        </div>
      )}
      <Card
        title="Bills"
        actions={
          <span className="flex flex-wrap gap-2">
            <Input
              aria-label="Search bills"
              placeholder="Bill number or patient"
              className="w-56"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
            <Select
              aria-label="Show bills"
              className="w-44"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="open">Open (not settled)</option>
              <option value="draft">Drafts</option>
              <option value="finalized">Unpaid</option>
              <option value="partially_paid">Part paid</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">All bills</option>
            </Select>
          </span>
        }
      >
        {bills.isPending && <Spinner />}
        <ErrorMessage error={bills.error} />
        {bills.data?.data.length === 0 && <p className="text-sm text-ink-500">No bills to show.</p>}
        {bills.data?.data.length > 0 && (
          <p className="mb-2 text-sm text-ink-600">{billsSummary(bills.data.data)}</p>
        )}
        {bills.data?.data.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Bill</th>
                <th className="py-2 pr-3">Patient</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3 text-right">Balance</th>
                <th className="py-2 pr-3">Opened</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {list.shown.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3">
                    <Link
                      to={`/billing/bills/${b.id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      {b.billNumber}
                    </Link>
                    {b.admission && (
                      <span className="block text-xs text-ink-500">
                        Inpatient · bed {b.admission.bedCode}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="font-medium">{b.patient.fullName}</span>
                    <span className="block text-xs text-ink-500">{b.patient.patientNumber}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="py-2 pr-3 text-right">{inrRupees(b.totalAmount)}</td>
                  <td className="py-2 pr-3 text-right">{inrRupees(b.balanceAmount)}</td>
                  <td className="py-2 pr-3">{formatDateTime(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ShowMoreButton hidden={list.hidden} onClick={list.more} />
      </Card>
    </>
  );
}

function PatientSearch({ value, onChange }) {
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['patients', 'search', term],
    queryFn: () => billingApi.searchPatients(term),
    enabled: term.trim().length >= 2,
  });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-outline px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{value.fullName}</span>{' '}
          <span className="text-ink-500">{value.patientNumber}</span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Input
        id="bill-patient"
        placeholder="Name or patient number"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      {found.isFetching && <Spinner />}
      <ErrorMessage error={found.error} />
      {found.data?.data.length === 0 && <p className="text-xs text-ink-500">No patient found.</p>}
      <ul className="divide-y divide-ink-100">
        {found.data?.data.slice(0, 8).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-sunk"
              onClick={() => onChange(p)}
            >
              {p.fullName} <span className="text-xs text-ink-500">{p.patientNumber}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewBillForm({ onClose }) {
  const { auth } = useBillingAccess();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [patient, setPatient] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [admissionId, setAdmissionId] = useState('');
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: billingApi.branches,
    enabled: auth.can('branches.read'),
  });
  const admissions = useQuery({
    queryKey: ['ipd', 'admissions', 'patient', patient?.id],
    queryFn: () => billingApi.admissionsOf(patient.id),
    enabled: Boolean(patient) && auth.can('ipd.read'),
  });
  const branchList = branches.data?.data ?? [];
  const save = useMutation({
    mutationFn: () =>
      billingApi.openBill({
        patientId: patient.id,
        ...(admissionId
          ? { admissionId }
          : { branchId: branchId || branchList[0]?.id || auth.me.branchIds?.[0] }),
      }),
    onSuccess: (bill) => {
      qc.invalidateQueries({ queryKey: ['billing'] });
      navigate(`/billing/bills/${bill.id}`);
    },
  });
  const openBillId = save.error?.code === 'OPEN_BILL_EXISTS' ? save.error.details?.billId : null;
  return (
    <Card title="New bill">
      {openBillId ? (
        <Alert tone="amber">
          {save.error.message}{' '}
          <Link className="font-semibold underline" to={`/billing/bills/${openBillId}`}>
            Open that bill
          </Link>
        </Alert>
      ) : (
        <ErrorMessage error={save.error} />
      )}
      <form
        className="mt-2 grid gap-3 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Patient" htmlFor="bill-patient">
          <PatientSearch value={patient} onChange={(p) => (setPatient(p), setAdmissionId(''))} />
        </Field>
        <div className="space-y-3">
          {branchList.length > 1 && !admissionId && (
            <Field label="Branch" htmlFor="bill-branch">
              <Select
                id="bill-branch"
                value={branchId || branchList[0].id}
                onChange={(e) => setBranchId(e.target.value)}
              >
                {branchList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {admissions.data?.data.length > 0 && (
            <Field label="Inpatient stay (optional)" htmlFor="bill-admission">
              <Select
                id="bill-admission"
                value={admissionId}
                onChange={(e) => setAdmissionId(e.target.value)}
              >
                <option value="">Not linked</option>
                {admissions.data.data.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.ward.name} · bed {a.bed.bedCode}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!patient || save.isPending}>
              Open bill
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

// -------------------------------------------------------------------------------- detail
const useBill = (id) =>
  useQuery({ queryKey: ['billing', 'bill', id], queryFn: () => billingApi.bill(id) });

const useRefreshBilling = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['billing'] });
};

/** One bill: its lines, totals and payments, and what can be done with it now. */
export function BillDetailPage() {
  const { id } = useParams();
  const { canManage, canPay } = useBillingAccess();
  const bill = useBill(id);
  if (bill.isPending) return <Spinner />;
  if (bill.error) return <ErrorMessage error={bill.error} />;
  const b = bill.data;
  const draft = b.status === 'draft';
  const payable = b.status === 'finalized' || b.status === 'partially_paid';
  return (
    <>
      <PageHeader
        title={`Bill ${b.billNumber}`}
        description={`${b.patient.fullName} · ${b.patient.patientNumber} · ${b.branch.name}`}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={b.status} />
            <Link
              to={`/billing/bills/${b.id}/print`}
              className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:underline"
            >
              Printable view
            </Link>
            <Link
              to="/billing"
              className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 hover:underline"
            >
              All bills
            </Link>
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-6">
          <LinesCard bill={b} canRemove={canManage && draft} />
          {canManage && draft && <AddLineForm billId={b.id} />}
        </div>
        <div className="min-w-0 space-y-6">
          <TotalsCard bill={b} />
          {canManage && draft && <FinalizeCard bill={b} />}
          {canPay && payable && <PaymentForm key={b.paidAmount} bill={b} />}
          <PaymentsCard bill={b} />
          {canManage && (draft || b.status === 'finalized') && <CancelForm bill={b} />}
          {b.status === 'cancelled' && <Alert tone="amber">Cancelled: {b.cancelReason}</Alert>}
        </div>
      </div>
    </>
  );
}

function LinesCard({ bill, canRemove }) {
  const refresh = useRefreshBilling();
  const remove = useMutation({
    mutationFn: (lineId) => billingApi.removeLine(bill.id, lineId),
    onSuccess: refresh,
  });
  return (
    <Card title="Charges">
      <ErrorMessage error={remove.error} />
      {bill.lines.length === 0 && <p className="text-sm text-ink-500">No charges yet.</p>}
      {bill.lines.length > 0 && (
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">Charge</th>
              <th className="py-2 pr-3 text-right">Qty</th>
              <th className="py-2 pr-3 text-right">Rate</th>
              <th className="py-2 pr-3 text-right">GST</th>
              <th className="py-2 pr-3 text-right">Amount</th>
              {canRemove && <th className="py-2 pr-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {bill.lines.map((l) => (
              <tr key={l.id}>
                <td className="py-2 pr-3">
                  <span className="font-medium">{l.description}</span>
                  <span className="block text-xs text-ink-500">
                    {CATEGORY[l.category] ?? l.category} · {l.serviceDate}
                  </span>
                </td>
                <td className="py-2 pr-3 text-right">{l.quantity}</td>
                <td className="py-2 pr-3 text-right">{inrRupees(l.unitPrice)}</td>
                <td className="py-2 pr-3 text-right">
                  {l.taxRatePercent} %
                  <span className="block text-xs text-ink-500">{inrRupees(l.taxAmount)}</span>
                </td>
                <td className="py-2 pr-3 text-right font-medium">{inrRupees(l.lineTotal)}</td>
                {canRemove && (
                  <td className="py-2 pr-3 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${l.description}`}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(l.id)}
                    >
                      Remove
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function AddLineForm({ billId }) {
  const refresh = useRefreshBilling();
  const empty = { category: 'consultation', description: '', quantity: '1', unitPrice: '' };
  const [line, setLine] = useState(empty);
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: (body) => billingApi.addLine(billId, body),
    onSuccess: () => {
      refresh();
      setLine({ ...empty, category: line.category });
    },
  });
  const submit = () => {
    const unitPrice = normalizeAmount(line.unitPrice, { allowNegative: true });
    if (unitPrice === null) return setProblem('Enter the price in rupees, e.g. 1500 or 1500.50');
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(line.quantity.trim()) || Number(line.quantity) <= 0) {
      return setProblem('Enter a quantity above zero');
    }
    setProblem(null);
    save.mutate({
      category: line.category,
      description: line.description.trim(),
      quantity: line.quantity.trim(),
      unitPrice,
    });
  };
  return (
    <Card title="Add a charge">
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Type" htmlFor="line-category">
          <Select
            id="line-category"
            value={line.category}
            onChange={(e) => setLine({ ...line, category: e.target.value })}
          >
            {Object.entries(CATEGORY).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="line-description">
          <Input
            id="line-description"
            required
            minLength={2}
            maxLength={200}
            value={line.description}
            onChange={(e) => setLine({ ...line, description: e.target.value })}
          />
        </Field>
        <Field label="Quantity" htmlFor="line-quantity">
          <Input
            id="line-quantity"
            inputMode="decimal"
            required
            value={line.quantity}
            onChange={(e) => setLine({ ...line, quantity: e.target.value })}
          />
        </Field>
        <Field
          label="Price per unit (₹)"
          htmlFor="line-price"
          hint="A negative price is a discount or correction."
        >
          <Input
            id="line-price"
            inputMode="decimal"
            required
            value={line.unitPrice}
            onChange={(e) => setLine({ ...line, unitPrice: e.target.value })}
          />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-2 text-xs text-ink-500">
            GST is added from the approved tax rule for this type of charge.
          </p>
          <Button type="submit" disabled={save.isPending}>
            Add charge
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TotalsCard({ bill }) {
  return (
    <Card title="Totals">
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between">
          <dt>Charges before GST</dt>
          <dd>{inrRupees(bill.subtotalAmount)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>GST</dt>
          <dd>{inrRupees(bill.taxAmount)}</dd>
        </div>
        <div className="flex justify-between border-t-2 border-ink-200 pt-1 font-bold">
          <dt>Total</dt>
          <dd>{inrRupees(bill.totalAmount)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Paid</dt>
          <dd>{inrRupees(bill.paidAmount)}</dd>
        </div>
        <div className="flex justify-between font-semibold">
          <dt>Balance due</dt>
          <dd>{inrRupees(bill.balanceAmount)}</dd>
        </div>
      </dl>
      {bill.admission && (
        <p className="mt-3 text-xs text-ink-500">
          Inpatient stay · bed {bill.admission.bedCode} · admitted{' '}
          {formatDateTime(bill.admission.admittedAt)}
        </p>
      )}
    </Card>
  );
}

function FinalizeCard({ bill }) {
  const refresh = useRefreshBilling();
  const save = useMutation({ mutationFn: () => billingApi.finalize(bill.id), onSuccess: refresh });
  return (
    <Card title="Finalize">
      <ErrorMessage error={save.error} />
      <p className="mb-3 text-sm text-ink-600">
        After finalizing, the charges cannot change. To correct a finalized bill that has no
        payments, cancel it and open a new one.
      </p>
      <Button disabled={save.isPending || bill.lines.length === 0} onClick={() => save.mutate()}>
        Finalize bill
      </Button>
    </Card>
  );
}

function PaymentForm({ bill }) {
  const refresh = useRefreshBilling();
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const [amount, setAmount] = useState(bill.balanceAmount);
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: (body) => billingApi.pay(bill.id, body, requestKey),
    onSuccess: () => {
      setRequestKey(newRequestKey());
      refresh();
    },
  });
  return (
    <Card title="Record a payment">
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const value = normalizeAmount(amount);
          if (value === null || value === '0.00') {
            return setProblem('Enter the amount received in rupees');
          }
          setProblem(null);
          save.mutate({ amount: value, method, reference: reference.trim() || null });
        }}
      >
        <Field
          label="Amount (₹)"
          htmlFor="pay-amount"
          hint={`Balance ${inrRupees(bill.balanceAmount)}`}
        >
          <Input
            id="pay-amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Paid by" htmlFor="pay-method">
          <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(MANUAL_PAYMENT_METHOD).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference (optional)" htmlFor="pay-reference" hint="UPI or card slip number">
          <Input
            id="pay-reference"
            maxLength={100}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={save.isPending}>
          Record payment
        </Button>
      </form>
    </Card>
  );
}

function PaymentsCard({ bill }) {
  return (
    <Card title="Payments">
      {bill.payments.length === 0 && <p className="text-sm text-ink-500">No payments yet.</p>}
      <ul className="divide-y divide-ink-100 text-sm">
        {bill.payments.map((p) => (
          <li key={p.id} className="flex justify-between gap-3 py-2">
            <span>
              {PAYMENT_METHOD[p.method] ?? p.method}
              {p.reference ? ` · ${p.reference}` : ''}
              <span className="block text-xs text-ink-500">
                {formatDateTime(p.receivedAt)}
                {p.receivedBy ? ` · ${p.receivedBy}` : ''}
              </span>
            </span>
            <span className="font-medium">{inrRupees(p.amount)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CancelForm({ bill }) {
  const refresh = useRefreshBilling();
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => billingApi.cancel(bill.id, reason.trim()),
    onSuccess: refresh,
  });
  return (
    <Card title="Cancel bill">
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Reason" htmlFor="cancel-reason">
          <Input
            id="cancel-reason"
            required
            minLength={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="danger" disabled={save.isPending}>
          Cancel bill
        </Button>
      </form>
    </Card>
  );
}

// --------------------------------------------------------------------------------- print
/** A plain bill for printing or saving as PDF (no menus, no buttons on paper). */
export function BillPrintPage() {
  const { id } = useParams();
  const { auth } = useBillingAccess();
  const bill = useBill(id);
  if (bill.isPending) return <Spinner />;
  if (bill.error) return <ErrorMessage error={bill.error} />;
  const b = bill.data;
  return (
    <div className="mx-auto max-w-3xl bg-surface p-6 text-ink-900">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Button onClick={() => window.print()}>Print / save as PDF</Button>
        <Link
          to={`/billing/bills/${b.id}`}
          className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:underline"
        >
          Back to the bill
        </Link>
      </div>
      <div className="flex flex-wrap justify-between gap-4 border-b-2 border-ink-900 pb-3">
        <div>
          <p className="font-display text-xl font-extrabold">{auth.me.organization.name}</p>
          <p className="text-sm">{b.branch.name}</p>
        </div>
        <div className="text-right text-sm">
          <p className="text-lg font-bold">
            {b.status === 'draft' ? 'Draft bill' : 'Bill'} {b.billNumber}
          </p>
          <p>{formatDateTime(b.finalizedAt ?? b.createdAt)}</p>
          <p className="font-semibold">{BILL_STATUS[b.status]?.label ?? b.status}</p>
        </div>
      </div>
      <p className="mt-3 text-sm">
        Patient: <span className="font-semibold">{b.patient.fullName}</span> (
        {b.patient.patientNumber}){b.admission ? ` · Inpatient, bed ${b.admission.bedCode}` : ''}
      </p>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="border-b-2 border-ink-300 text-xs uppercase">
          <tr>
            <th className="py-1 pr-2">Charge</th>
            <th className="py-1 pr-2 text-right">Qty</th>
            <th className="py-1 pr-2 text-right">Rate</th>
            <th className="py-1 pr-2 text-right">Taxable</th>
            <th className="py-1 pr-2 text-right">GST</th>
            <th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-200">
          {b.lines.map((l) => (
            <tr key={l.id}>
              <td className="py-1 pr-2">
                {l.description}
                <span className="block text-xs text-ink-600">
                  {CATEGORY[l.category] ?? l.category} · {l.serviceDate}
                </span>
              </td>
              <td className="py-1 pr-2 text-right">{l.quantity}</td>
              <td className="py-1 pr-2 text-right">{inrRupees(l.unitPrice)}</td>
              <td className="py-1 pr-2 text-right">{inrRupees(l.taxableAmount)}</td>
              <td className="py-1 pr-2 text-right">
                {l.taxRatePercent} % · {inrRupees(l.taxAmount)}
              </td>
              <td className="py-1 text-right">{inrRupees(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <table className="text-sm">
          <caption className="text-left text-xs font-semibold uppercase">GST by rate</caption>
          <tbody>
            {b.taxSummary.map((t) => (
              <tr key={t.ratePercent}>
                <td className="pr-3">{t.ratePercent} %</td>
                <td className="pr-3 text-right">{inrRupees(t.taxableAmount)}</td>
                <td className="text-right">{inrRupees(t.taxAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Charges before GST</dt>
            <dd>{inrRupees(b.subtotalAmount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>GST</dt>
            <dd>{inrRupees(b.taxAmount)}</dd>
          </div>
          <div className="flex justify-between border-t-2 border-ink-900 font-bold">
            <dt>Total</dt>
            <dd>{inrRupees(b.totalAmount)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Paid</dt>
            <dd>{inrRupees(b.paidAmount)}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt>Balance due</dt>
            <dd>{inrRupees(b.balanceAmount)}</dd>
          </div>
        </dl>
      </div>
      {b.payments.length > 0 && (
        <p className="mt-4 text-sm">
          Payments:{' '}
          {b.payments
            .map(
              (p) =>
                `${inrRupees(p.amount)} ${PAYMENT_METHOD[p.method] ?? p.method}${
                  p.reference ? ` · ${p.reference}` : ''
                } · ${formatDateTime(p.receivedAt)}`,
            )
            .join('; ')}
        </p>
      )}
    </div>
  );
}
