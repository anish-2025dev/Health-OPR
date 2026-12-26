import { useState } from 'react';
import { TabBar } from '@/components/Tabs';
import { useUrlTab } from '@/lib/use-url-tab';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, plural } from '@/lib/format';
import { inrPaise, paiseToRupees, rupeesToPaise } from '@/lib/money';
import { useAuth } from '@/features/auth/auth-context';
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
import { fmtDate } from '@/features/attendance/format';
import { REQUEST_TONE } from '@/features/leave/format';
import { LoanSettingsCard, PaymentLine } from './LoanPages';
import { ClaimFiles, FilePicker } from './ClaimFiles';

const istDate = (instant) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(instant));
import { uploadAll } from '@/lib/files';

const CLAIM_TYPES = {
  insurance: 'Insurance',
  salary_advance: 'Salary advance',
  loan: 'Employee loan',
  other: 'Other benefit',
};
const REPAYABLE = ['loan', 'salary_advance'];
const hasRole = (auth, key) => Boolean(auth.me?.roles?.some((r) => r.role === key));

/** True only for absolute https:// URLs (blocks javascript:, data: and other schemes). */
const isHttpsUrl = (value) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

const typeLabel = (c) =>
  c.claimType === 'other' && c.claimTypeLabel ? c.claimTypeLabel : CLAIM_TYPES[c.claimType];

const textarea = 'w-full rounded-lg border border-ink-300 px-3 py-2 text-sm';

const EMPTY = {
  claimType: 'salary_advance',
  claimTypeLabel: '',
  amount: '',
  purpose: '',
  requestedDate: '',
  durationMonths: '',
  repaymentNotes: '',
  supportingDocumentUrl: '',
  additionalComments: '',
};

function NewClaimForm({ onDone }) {
  const queryClient = useQueryClient();
  // The owner switches loans and salary advances on or off; switched-off types are not offered.
  const options = useQuery({
    queryKey: ['me', 'claims', 'options'],
    queryFn: () => apiFetch('/me/claims/options'),
  });
  const available = Object.keys(CLAIM_TYPES).filter(
    (k) =>
      (k !== 'loan' || options.data?.loansEnabled) &&
      (k !== 'salary_advance' || options.data?.advancesEnabled),
  );
  const off = options.data
    ? [
        !options.data.advancesEnabled && 'salary advances',
        !options.data.loansEnabled && 'employee loans',
      ].filter(Boolean)
    : [];
  const uploadsOff = options.data?.uploadsAvailable === false;
  const [chosen, setForm] = useState(EMPTY);
  const [files, setFiles] = useState([]);
  const [uploadFailed, setUploadFailed] = useState([]);
  const form = available.includes(chosen.claimType)
    ? chosen
    : {
        ...chosen,
        claimType: available.includes('salary_advance') ? 'salary_advance' : 'insurance',
      };
  // One key per form, so a double click or a retry never creates two requests.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const paise = form.amount ? rupeesToPaise(form.amount) : undefined;
  const repayable = REPAYABLE.includes(form.claimType);

  const submit = useMutation({
    mutationFn: async () => {
      const body = {
        claimType: form.claimType,
        purpose: form.purpose.trim(),
        idempotencyKey,
      };
      if (paise) body.requestedAmount = paise;
      if (form.claimType === 'other' && form.claimTypeLabel.trim()) {
        body.claimTypeLabel = form.claimTypeLabel.trim();
      }
      if (form.requestedDate) body.requestedDate = form.requestedDate;
      if (repayable && form.durationMonths) body.durationMonths = Number(form.durationMonths);
      if (repayable && form.repaymentNotes.trim()) body.repaymentNotes = form.repaymentNotes.trim();
      if (form.supportingDocumentUrl.trim()) {
        body.supportingDocumentUrl = form.supportingDocumentUrl.trim();
      }
      if (form.additionalComments.trim()) {
        body.additionalComments = form.additionalComments.trim();
      }
      const claim = await apiFetch('/me/claims', { method: 'POST', body });
      return { claim, failed: files.length ? await uploadAll(claim.id, files) : [] };
    },
    onSuccess: ({ failed }) => {
      queryClient.invalidateQueries({ queryKey: ['me', 'claims'] });
      // The request exists even if a file failed; the employee can add it from the request.
      if (failed.length) setUploadFailed(failed);
      else onDone();
    },
  });

  const months = Number(form.durationMonths);
  const badMonths =
    form.durationMonths !== '' && !(Number.isInteger(months) && months >= 1 && months <= 60);

  return (
    <Card title="New request">
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit.mutate();
        }}
      >
        <Field
          label="Type"
          htmlFor="cl-type"
          hint={
            off.length
              ? `Your organization does not offer ${off.join(' or ')} at the moment.`
              : null
          }
        >
          <Select id="cl-type" value={form.claimType} onChange={set('claimType')}>
            {Object.entries(CLAIM_TYPES)
              .filter(([k]) => available.includes(k))
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </Select>
        </Field>
        {form.claimType === 'other' && (
          <Field label="Benefit name" htmlFor="cl-label">
            <Input
              id="cl-label"
              value={form.claimTypeLabel}
              onChange={set('claimTypeLabel')}
              maxLength={100}
            />
          </Field>
        )}
        <Field
          label="Amount (₹)"
          htmlFor="cl-amount"
          error={paise === null ? 'Enter an amount like 25000 or 25000.50' : undefined}
        >
          <Input
            id="cl-amount"
            inputMode="decimal"
            value={form.amount}
            onChange={set('amount')}
            placeholder="25000"
          />
        </Field>
        <Field label="Needed by (optional)" htmlFor="cl-date">
          <Input
            id="cl-date"
            type="date"
            value={form.requestedDate}
            onChange={set('requestedDate')}
          />
        </Field>
        {repayable && (
          <>
            <Field
              label="Duration (months)"
              htmlFor="cl-months"
              error={badMonths ? 'Between 1 and 60 months' : undefined}
            >
              <Input
                id="cl-months"
                type="number"
                min={1}
                max={60}
                value={form.durationMonths}
                onChange={set('durationMonths')}
              />
            </Field>
            <Field label="Proposed repayment" htmlFor="cl-repay">
              <Input
                id="cl-repay"
                value={form.repaymentNotes}
                onChange={set('repaymentNotes')}
                placeholder="e.g. ₹5,000 a month from salary"
                maxLength={1000}
              />
            </Field>
          </>
        )}
        <div className="sm:col-span-3">
          <Field label="Purpose" htmlFor="cl-purpose">
            <textarea
              id="cl-purpose"
              className={textarea}
              rows={2}
              value={form.purpose}
              onChange={set('purpose')}
              maxLength={1000}
            />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Field
            label="Link to supporting document (optional)"
            htmlFor="cl-doc"
            hint={
              uploadsOff
                ? 'A shared link to a bill or letter. File upload is not available on this server yet.'
                : 'Optional shared link (https://) to a bill or letter.'
            }
          >
            <Input
              id="cl-doc"
              type="url"
              pattern="https://.*"
              value={form.supportingDocumentUrl}
              onChange={set('supportingDocumentUrl')}
              placeholder="https://"
            />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Field label="Other comments (optional)" htmlFor="cl-notes">
            <Input
              id="cl-notes"
              value={form.additionalComments}
              onChange={set('additionalComments')}
              maxLength={2000}
            />
          </Field>
        </div>
        {!uploadsOff && (
          <div className="sm:col-span-3">
            <FilePicker files={files} onChange={setFiles} />
          </div>
        )}
        <div className="space-y-2 sm:col-span-3">
          <ErrorMessage error={submit.error} />
          {uploadFailed.length > 0 && (
            <Alert tone="amber">
              Your request was sent, but {uploadFailed.join(', ')} could not be uploaded. Add it
              again from the request below.
            </Alert>
          )}
          <div className="flex gap-2">
            <Button
              type="submit"
              disabled={
                submit.isPending ||
                uploadFailed.length > 0 ||
                form.purpose.trim().length < 3 ||
                paise === null ||
                badMonths
              }
            >
              Send request
            </Button>
            <Button variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function AmountLine({ claim }) {
  return (
    <span className="block text-xs text-ink-500">
      Requested {inrPaise(claim.requestedAmount)}
      {claim.approvedAmount && ` · approved ${inrPaise(claim.approvedAmount)}`}
      {claim.status === 'approved' &&
        REPAYABLE.includes(claim.claimType) &&
        ` · repaid ${inrPaise(claim.repaidAmount)} · outstanding ${inrPaise(claim.outstandingAmount)}`}
    </span>
  );
}

/** Employee financial requests (SRS §9.1–9.3). */
export function MyClaimsPage() {
  const [creating, setCreating] = useState(false);
  const claims = useQuery({ queryKey: ['me', 'claims'], queryFn: () => apiFetch('/me/claims') });

  return (
    <>
      <PageHeader
        title="Loans & advances"
        description="Insurance, salary advances and loans. HR reviews every request."
        actions={!creating && <Button onClick={() => setCreating(true)}>New request</Button>}
      />
      <div className="space-y-6">
        {creating && <NewClaimForm onDone={() => setCreating(false)} />}
        <Card title="My requests">
          {claims.isPending && <Spinner />}
          <ErrorMessage error={claims.error} />
          {claims.data?.data.length === 0 && (
            <p className="text-sm text-ink-500">No requests yet.</p>
          )}
          <ul className="divide-y divide-ink-100 text-sm">
            {claims.data?.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <span className="min-w-0">
                  <span className="font-medium">{typeLabel(c)}</span> ·{' '}
                  {fmtDate(c.createdAt.slice(0, 10))}
                  <span className="block text-ink-600">{c.purpose}</span>
                  <AmountLine claim={c} />
                  <PaymentLine claim={c} />
                  <ClaimFiles
                    claim={c}
                    base={`/me/claims/${c.id}`}
                    canEdit={c.status === 'pending'}
                  />
                  {c.decidedBy && (
                    <span className="block text-xs text-ink-500">
                      {c.status === 'approved' ? 'Approved' : 'Decided'} by {c.decidedBy.fullName}
                      {c.decisionComment && `: ${c.decisionComment}`}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  {c.repaymentComplete && <Badge tone="green">repaid</Badge>}
                  <Badge tone={REQUEST_TONE[c.status]}>{c.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function DecideForm({ claim, onDone, limit, owner = false }) {
  const queryClient = useQueryClient();
  const isLoan = REPAYABLE.includes(claim.claimType);
  const [amount, setAmount] = useState(paiseToRupees(claim.requestedAmount) ?? '');
  const [months, setMonths] = useState(claim.durationMonths ? String(claim.durationMonths) : '');
  const [comment, setComment] = useState('');
  const paise = amount ? rupeesToPaise(amount) : undefined;
  const n = Number(months);
  const badMonths = isLoan && !(Number.isInteger(n) && n >= 1 && n <= 120);
  // The owner may approve any amount; HR only up to its limit.
  const overLimit = Boolean(!owner && isLoan && limit && paise && BigInt(paise) > BigInt(limit));
  const instalment = isLoan && paise && !badMonths ? (BigInt(paise) / BigInt(n)).toString() : null;
  // Whole paise: the last instalment takes the remainder, so the instalments add up exactly (B12).
  const lastInstalment =
    instalment && n > 1 ? (BigInt(paise) - BigInt(instalment) * BigInt(n - 1)).toString() : null;
  const decide = useMutation({
    mutationFn: (status) =>
      apiFetch(`/hr/claims/${claim.id}/decide`, {
        method: 'POST',
        body: {
          status,
          ...(comment.trim() ? { decisionComment: comment.trim() } : {}),
          ...(status === 'approved' && paise ? { approvedAmount: paise } : {}),
          ...(status === 'approved' && isLoan ? { approvedMonths: n } : {}),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['claims'] });
      onDone?.();
    },
  });
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field
        label="Approved amount (₹)"
        htmlFor={`d-amt-${claim.id}`}
        error={
          paise === null
            ? 'Enter an amount like 25000 or 25000.50'
            : overLimit
              ? `More than the ${inrPaise(limit)} HR may approve: the owner can approve it`
              : undefined
        }
        hint={
          isLoan && limit
            ? owner
              ? `HR may approve up to ${inrPaise(limit)}; as the owner you can approve any amount`
              : `HR may approve up to ${inrPaise(limit)}`
            : undefined
        }
      >
        <Input
          id={`d-amt-${claim.id}`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      {isLoan && (
        <Field
          label="Repay over (months)"
          htmlFor={`d-mo-${claim.id}`}
          error={months !== '' && badMonths ? 'Between 1 and 120 months' : undefined}
          hint={
            instalment
              ? lastInstalment && lastInstalment !== instalment
                ? `${n - 1} × ${inrPaise(instalment)}, last ${inrPaise(lastInstalment)}, from salary`
                : `${inrPaise(instalment)} a month from salary`
              : undefined
          }
        >
          <Input
            id={`d-mo-${claim.id}`}
            type="number"
            min={1}
            max={120}
            value={months}
            onChange={(e) => setMonths(e.target.value)}
          />
        </Field>
      )}
      <div className={isLoan ? '' : 'sm:col-span-2'}>
        <Field label="Comment" htmlFor={`d-cm-${claim.id}`}>
          <Input
            id={`d-cm-${claim.id}`}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={1000}
            placeholder="Reason, conditions or repayment terms"
          />
        </Field>
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <Button
          size="sm"
          disabled={decide.isPending || paise === null || badMonths || overLimit}
          onClick={() => decide.mutate('approved')}
        >
          Approve
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={decide.isPending}
          onClick={() => decide.mutate('rejected')}
        >
          Reject
        </Button>
      </div>
      <div className="sm:col-span-3">
        <ErrorMessage error={decide.error} />
      </div>
    </div>
  );
}

function RepayForm({ claim }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const paise = amount ? rupeesToPaise(amount) : undefined;
  const repay = useMutation({
    mutationFn: () =>
      apiFetch(`/hr/claims/${claim.id}/repay`, { method: 'POST', body: { amount: paise } }),
    onSuccess: () => {
      setAmount('');
      queryClient.invalidateQueries({ queryKey: ['claims'] });
    },
  });
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        repay.mutate();
      }}
    >
      <Field
        label="Record a repayment (₹)"
        htmlFor={`r-${claim.id}`}
        error={paise === null ? 'Enter an amount like 5000 or 5000.50' : undefined}
      >
        <Input
          id={`r-${claim.id}`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Button type="submit" size="sm" disabled={!paise || repay.isPending}>
        Record
      </Button>
      <div className="w-full">
        <ErrorMessage error={repay.error} />
      </div>
    </form>
  );
}

function ClaimRow({ claim, canManage, isHr, isOwner, limits }) {
  const [open, setOpen] = useState(false);
  const isLoan = REPAYABLE.includes(claim.claimType);
  const owes =
    claim.status === 'approved' &&
    isLoan &&
    claim.payment?.status === 'paid' &&
    !claim.repaymentComplete &&
    claim.outstandingAmount !== '0';
  const limit = claim.claimType === 'loan' ? limits?.loans.hrLimit : limits?.advances.hrLimit;
  const needsOwner =
    claim.status === 'pending' &&
    isLoan &&
    Boolean(limit) &&
    BigInt(claim.requestedAmount ?? 0) > BigInt(limit);
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span className="font-medium">{claim.employee.fullName}</span>{' '}
          {needsOwner && (
            <span className="mr-1 rounded-full bg-warning-100 px-2 py-0.5 text-xs font-medium text-warning-800">
              Needs owner approval
            </span>
          )}
          <span className="text-xs text-ink-500">
            {claim.employee.employeeNumber}
            {claim.employee.department && ` · ${claim.employee.department}`}
          </span>
          <span className="block">
            {typeLabel(claim)} · {claim.purpose}
          </span>
          <AmountLine claim={claim} />
          <PaymentLine claim={claim} />
        </button>
        <span className="flex items-center gap-2">
          {claim.repaymentComplete && <Badge tone="green">repaid</Badge>}
          <Badge tone={REQUEST_TONE[claim.status]}>{claim.status}</Badge>
        </span>
      </div>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl bg-sunk p-3">
          <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
            <div>
              <dt className="inline text-ink-500">Submitted: </dt>
              <dd className="inline">{formatDateTime(claim.createdAt)}</dd>
            </div>
            {/* An empty "Needed by" is stored as the day it was sent (the column can't be empty),
                so it is shown only when the employee chose another date. */}
            {claim.requestedDate && claim.requestedDate !== istDate(claim.createdAt) && (
              <div>
                <dt className="inline text-ink-500">Needed by: </dt>
                <dd className="inline">{fmtDate(claim.requestedDate)}</dd>
              </div>
            )}
            {claim.durationMonths && (
              <div>
                <dt className="inline text-ink-500">Duration: </dt>
                <dd className="inline">{plural(claim.durationMonths, 'month')}</dd>
              </div>
            )}
            {claim.repaymentNotes && (
              <div>
                <dt className="inline text-ink-500">Proposed repayment: </dt>
                <dd className="inline">{claim.repaymentNotes}</dd>
              </div>
            )}
            {claim.additionalComments && (
              <div className="sm:col-span-2">
                <dt className="inline text-ink-500">Comments: </dt>
                <dd className="inline">{claim.additionalComments}</dd>
              </div>
            )}
            {claim.supportingDocumentUrl && (
              <div className="sm:col-span-2">
                <dt className="inline text-ink-500">Document: </dt>
                <dd className="inline">
                  {/* Only https links are clickable; anything else (older data) is shown as text. */}
                  {!isHttpsUrl(claim.supportingDocumentUrl) ? (
                    <span className="break-all">
                      {claim.supportingDocumentUrl} (not a safe link)
                    </span>
                  ) : (
                    <a
                      href={claim.supportingDocumentUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-brand-700 underline"
                    >
                      open link
                    </a>
                  )}
                </dd>
              </div>
            )}
            {claim.decidedBy && (
              <div className="sm:col-span-2">
                <dt className="inline text-ink-500">Decided by: </dt>
                <dd className="inline">
                  {claim.decidedBy.fullName} on {formatDateTime(claim.decidedAt)}
                  {claim.decisionComment && ` — ${claim.decisionComment}`}
                </dd>
              </div>
            )}
          </dl>
          <ClaimFiles claim={claim} base={`/hr/claims/${claim.id}`} />
          {canManage && claim.status === 'pending' && (!isLoan || isHr || isOwner) && (
            <DecideForm claim={claim} limit={limit} owner={isOwner} onDone={() => setOpen(false)} />
          )}
          {canManage && claim.status === 'pending' && isLoan && !isHr && !isOwner && (
            <p className="text-xs text-ink-500">
              Loans and salary advances are decided by HR (the owner above HR&apos;s limit).
            </p>
          )}
          {canManage && owes && <RepayForm claim={claim} />}
        </div>
      )}
    </li>
  );
}

function StatsTable({ title, columns, rows }) {
  if (!rows.length) return null;
  return (
    <Card title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-500">
              {columns.map(([label], i) => (
                <th key={label} className={`py-1 pr-3 font-medium ${i ? 'text-right' : ''}`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map((r, idx) => (
              <tr key={idx}>
                {columns.map(([label, get], i) => (
                  <td key={label} className={`py-1.5 pr-3 ${i ? 'text-right' : ''}`}>
                    {get(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * HR review of financial requests (SRS §9.3) and the owner's audit view (§9.4). Only users with
 * claims.manage can decide or record repayments; the API enforces the same rule.
 */
export function ClaimsAdminPage() {
  const auth = useAuth();
  const canManage = auth.can('claims.manage');
  const isHr = hasRole(auth, 'hr_manager');
  const isOwner = hasRole(auth, 'organization_owner');
  const limits = useQuery({
    queryKey: ['claims', 'loan-settings'],
    queryFn: () => apiFetch('/hr/claims/loan-settings'),
  });
  const [status, setStatus] = useState('pending');
  const [claimType, setClaimType] = useState('all');
  const params = new URLSearchParams({ status, claimType, limit: '200' });
  const list = useQuery({
    queryKey: ['claims', 'list', params.toString()],
    queryFn: () => apiFetch(`/hr/claims?${params}`),
  });
  const stats = useQuery({
    queryKey: ['claims', 'analytics'],
    queryFn: () => apiFetch('/hr/claims/analytics'),
  });
  const t = stats.data?.totals;
  // One section at a time (owner request 2026-12-14: no long scrolling).
  const tabs = [
    ['requests', 'Requests'],
    ['reports', 'Reports'],
    ['settings', 'Loan settings'],
  ];
  const [tab, setTab] = useUrlTab(tabs);

  return (
    <>
      <PageHeader
        title="Loans, advances & claims"
        description="Insurance, salary advances and loans: approvals, repayments and who decided"
      />
      <div className="space-y-6">
        <ErrorMessage error={stats.error} />
        {t && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Pending', t.pendingCount],
              ['Approved', t.approvedCount],
              ['Rejected', t.rejectedCount],
              ['Approved amount', inrPaise(t.totalApprovedAmount)],
              ['Outstanding', inrPaise(t.totalOutstandingAmount)],
            ].map(([label, value]) => (
              <div key={label} className="tile lift p-4">
                <p className="text-xs text-ink-500">{label}</p>
                <p className="mt-1 text-xl font-bold text-ink-900">{value}</p>
              </div>
            ))}
          </div>
        )}
        {!canManage && (
          <Alert tone="amber">You can view and audit requests. Only HR can approve them.</Alert>
        )}
        <TabBar tabs={tabs} current={tab} onSelect={setTab} label="Financial request sections" />
        {tab === 'settings' && <LoanSettingsCard />}
        {tab === 'requests' && (
          <Card title={`Requests${list.data ? ` (${list.data.total})` : ''}`}>
            <div className="mb-3 grid gap-3 sm:grid-cols-4">
              <Field label="Status" htmlFor="cf-status">
                <Select id="cf-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="all">All</option>
                </Select>
              </Field>
              <Field label="Type" htmlFor="cf-type">
                <Select
                  id="cf-type"
                  value={claimType}
                  onChange={(e) => setClaimType(e.target.value)}
                >
                  <option value="all">All</option>
                  {Object.entries(CLAIM_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {list.isPending && <Spinner />}
            <ErrorMessage error={list.error} />
            {list.data?.data.length === 0 && <p className="text-sm text-ink-500">No requests.</p>}
            <ul className="divide-y divide-ink-100">
              {list.data?.data.map((c) => (
                <ClaimRow
                  key={c.id}
                  claim={c}
                  canManage={canManage}
                  isHr={isHr}
                  isOwner={isOwner}
                  limits={limits.data}
                />
              ))}
            </ul>
          </Card>
        )}
        {tab === 'reports' && stats.data && (
          <div className="grid gap-6 lg:grid-cols-2">
            <StatsTable
              title="By type"
              columns={[
                ['Type', (r) => CLAIM_TYPES[r.type]],
                ['Requests', (r) => r.count],
                ['Approved', (r) => inrPaise(r.approvedAmount)],
                ['Outstanding', (r) => inrPaise(r.outstandingAmount)],
              ]}
              rows={Object.entries(stats.data.byType).map(([type, v]) => ({ type, ...v }))}
            />
            <StatsTable
              title="By department"
              columns={[
                ['Department', (r) => r.department],
                ['Requests', (r) => r.totalRequests],
                ['Approved', (r) => inrPaise(r.totalApprovedAmount)],
                ['Outstanding', (r) => inrPaise(r.totalOutstandingAmount)],
              ]}
              rows={stats.data.byDepartment}
            />
            <StatsTable
              title="Decisions by approver"
              columns={[
                ['Approver', (r) => r.hrName],
                ['Decided', (r) => r.totalDecided],
                ['Approved', (r) => r.approved],
                ['Rejected', (r) => r.rejected],
                ['Amount approved', (r) => inrPaise(r.totalApprovedAmount)],
              ]}
              rows={stats.data.byHr}
            />
          </div>
        )}
      </div>
    </>
  );
}
