import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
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
import { formatDateTime } from '@/lib/format';
import { inrPaise, inrRupees } from '@/lib/money';
import { CLAIM_STAGE, NEXT_STAGES, insuranceApi, newRequestKey } from './insurance-api';

function useInsuranceAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    branchIds: auth.me?.branchIds ?? null,
    canManage: auth.can('insurance.manage') && writable,
    canSettle: auth.can('insurance.settle') && writable,
    canReadBranches: auth.can('branches.read'),
    canReadBilling: auth.can('billing.read'),
  };
}

export const StageBadge = ({ stage }) => (
  <Badge tone={CLAIM_STAGE[stage]?.tone}>{CLAIM_STAGE[stage]?.label ?? stage}</Badge>
);

export function InsurancePage() {
  const { canManage } = useInsuranceAccess();
  const [params] = useSearchParams();
  const initialQ = params.get('q') ?? '';
  const [stage, setStage] = useState(initialQ ? 'all' : 'open');
  const [term, setTerm] = useState(initialQ);
  const [open, setOpen] = useState(false);
  const q = term.trim().length >= 2 ? term.trim() : '';
  const claims = useQuery({
    queryKey: ['insurance', 'claims', stage, q],
    queryFn: () => insuranceApi.claims({ stage, q }),
  });
  const summary = claims.data?.summary;

  return (
    <>
      <PageHeader
        title="TPA & insurance"
        description="Patient preauthorization, claim submissions, queries, approvals and bill settlement."
        actions={canManage && <Button onClick={() => setOpen((v) => !v)}>New claim</Button>}
      />
      {summary && (
        <div className="mb-6 grid gap-4 sm:grid-cols-4">
          <Card title="Total claims">
            <p className="text-2xl font-bold">{summary.totalClaims}</p>
          </Card>
          <Card title="Pending claims">
            <p className="text-2xl font-bold">{summary.pendingClaims}</p>
            <p className="text-xs text-ink-500">{inrPaise(summary.pendingPaise)} claimed</p>
          </Card>
          <Card title="Approved">
            <p className="text-2xl font-bold">{inrPaise(summary.approvedPaise)}</p>
          </Card>
          <Card title="Paid">
            <p className="text-2xl font-bold">{inrPaise(summary.paidPaise)}</p>
          </Card>
        </div>
      )}
      {open && canManage && (
        <div className="mb-6">
          <NewClaimForm onClose={() => setOpen(false)} />
        </div>
      )}
      <Card
        title="Claims worklist"
        actions={
          <span className="flex flex-wrap gap-2">
            <Input
              aria-label="Search claims"
              placeholder="Claim ID, insurer or patient"
              className="w-56"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
            <Select
              aria-label="Filter stage"
              className="w-44"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
            >
              <option value="open">Open claims</option>
              <option value="all">All claims</option>
              {Object.entries(CLAIM_STAGE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </Select>
          </span>
        }
      >
        {claims.isPending && <Spinner />}
        <ErrorMessage error={claims.error} />
        {claims.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">No insurance claims to show.</p>
        )}
        {claims.data?.data.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Claim ID</th>
                <th className="py-2 pr-3">Patient</th>
                <th className="py-2 pr-3">Insurer / TPA</th>
                <th className="py-2 pr-3">Claimed</th>
                <th className="py-2 pr-3">Approved</th>
                <th className="py-2 pr-3">Stage</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {claims.data.data.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 pr-3 font-medium">
                    <Link
                      className="text-brand-700 hover:underline"
                      to={`/insurance/claims/${c.id}`}
                    >
                      {c.claimNumber}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">
                    {c.patient.fullName}
                    <span className="block text-xs text-ink-500">{c.patient.patientNumber}</span>
                  </td>
                  <td className="py-2 pr-3">{c.insurerName}</td>
                  <td className="py-2 pr-3">{inrRupees(c.claimedAmount)}</td>
                  <td className="py-2 pr-3">{inrRupees(c.approvedAmount)}</td>
                  <td className="py-2 pr-3">
                    <StageBadge stage={c.stage} />
                  </td>
                  <td className="py-2">
                    <Link
                      className="text-sm font-semibold text-brand-700 hover:underline"
                      to={`/insurance/claims/${c.id}`}
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

const isClaimableBill = (b) => b.status === 'finalized' || b.status === 'partially_paid';

function NewClaimForm({ onClose }) {
  const qc = useQueryClient();
  const { branchIds, canReadBranches, canReadBilling } = useInsuranceAccess();
  const [term, setTerm] = useState('');
  const [patientId, setPatientId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [billId, setBillId] = useState('');
  const [insurerName, setInsurerName] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [claimedAmount, setClaimedAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [key] = useState(newRequestKey);

  const branches = useQuery({
    queryKey: ['insurance', 'branches'],
    queryFn: () => insuranceApi.branches(),
    enabled: canReadBranches,
  });
  const branchOptions = (branches.data?.data ?? []).filter(
    (b) => branchIds === null || branchIds.includes(b.id),
  );
  const selectedBranchId =
    branchId ||
    (branchOptions.length === 1
      ? branchOptions[0].id
      : branchIds?.length === 1
        ? branchIds[0]
        : '');

  const patients = useQuery({
    queryKey: ['insurance', 'patients', term],
    queryFn: () => insuranceApi.searchPatients(term.trim()),
    enabled: term.trim().length >= 2,
  });
  const bills = useQuery({
    queryKey: ['insurance', 'bills', patientId, selectedBranchId],
    queryFn: () => insuranceApi.eligibleBills(patientId, selectedBranchId || undefined),
    enabled: Boolean(patientId && canReadBilling),
  });
  const eligibleBills = (bills.data?.data ?? []).filter(isClaimableBill);
  const selectedBill = eligibleBills.find((b) => b.id === billId) ?? null;

  const save = useMutation({
    mutationFn: () => {
      const resolvedBranch = selectedBill?.branch?.id ?? (selectedBranchId || undefined);
      const body = {
        patientId,
        billId: billId || null,
        insurerName: insurerName.trim(),
        policyNumber: policyNumber.trim() || null,
        claimedAmount: claimedAmount.trim(),
        notes: notes.trim() || null,
      };
      if (resolvedBranch) body.branchId = resolvedBranch;
      return insuranceApi.createClaim(body, key);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['insurance'] });
      onClose();
    },
  });

  const needsBranchChoice = branchOptions.length > 1 && !selectedBranchId && !selectedBill;

  return (
    <Card title="New insurance claim">
      <ErrorMessage error={save.error} />
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Find patient" htmlFor="ins-psearch">
          <Input
            id="ins-psearch"
            value={term}
            placeholder="Name or patient ID"
            onChange={(e) => setTerm(e.target.value)}
          />
        </Field>
        <Field label="Patient" htmlFor="ins-patient">
          <Select
            id="ins-patient"
            required
            value={patientId}
            onChange={(e) => {
              setPatientId(e.target.value);
              setBillId('');
            }}
          >
            <option value="">Choose patient</option>
            {(patients.data?.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.patientNumber})
              </option>
            ))}
          </Select>
        </Field>
        {branchOptions.length > 1 && (
          <Field label="Branch" htmlFor="ins-branch">
            <Select
              id="ins-branch"
              required={!selectedBill}
              value={selectedBranchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setBillId('');
              }}
            >
              <option value="">Choose branch</option>
              {branchOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {canReadBilling && (
          <Field
            label="Eligible bill (optional for preauth)"
            htmlFor="ins-bill"
            hint="A finalized or partially paid bill must be linked before marking the claim paid."
          >
            <Select
              id="ins-bill"
              value={billId}
              disabled={!patientId}
              onChange={(e) => {
                const nextBillId = e.target.value;
                setBillId(nextBillId);
                const match = eligibleBills.find((b) => b.id === nextBillId);
                if (match?.branch?.id) setBranchId(match.branch.id);
              }}
            >
              <option value="">Link later (preauthorization)</option>
              {eligibleBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} · Balance {inrRupees(b.balanceAmount)} ({b.branch.name})
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Insurance / TPA name" htmlFor="ins-name">
          <Input
            id="ins-name"
            required
            minLength={2}
            value={insurerName}
            onChange={(e) => setInsurerName(e.target.value)}
          />
        </Field>
        <Field label="Policy number (optional)" htmlFor="ins-policy">
          <Input
            id="ins-policy"
            value={policyNumber}
            onChange={(e) => setPolicyNumber(e.target.value)}
          />
        </Field>
        <Field label="Claim amount (₹)" htmlFor="ins-amt">
          <Input
            id="ins-amt"
            required
            inputMode="decimal"
            value={claimedAmount}
            onChange={(e) => setClaimedAmount(e.target.value)}
          />
        </Field>
        <Field label="Notes (optional)" htmlFor="ins-notes">
          <Input id="ins-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={save.isPending || !patientId || needsBranchChoice}>
            Create claim
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function LinkBillCard({ claim }) {
  const qc = useQueryClient();
  const { canReadBilling } = useInsuranceAccess();
  const [billId, setBillId] = useState('');
  const bills = useQuery({
    queryKey: ['insurance', 'bills', claim.patient.id, claim.branch.id],
    queryFn: () => insuranceApi.eligibleBills(claim.patient.id, claim.branch.id),
    enabled: canReadBilling,
  });
  const eligible = (bills.data?.data ?? []).filter(
    (b) => isClaimableBill(b) && b.branch.id === claim.branch.id,
  );
  const link = useMutation({
    mutationFn: () => insuranceApi.linkBill(claim.id, billId),
    onSuccess: () => {
      setBillId('');
      qc.invalidateQueries({ queryKey: ['insurance'] });
    },
  });

  return (
    <Card title="Link eligible bill">
      <p className="mb-3 text-sm text-ink-600">
        A finalized or partially paid bill in {claim.branch.name} must be linked before this claim
        can be marked paid.
      </p>
      {!canReadBilling ? (
        <Alert tone="amber">Bill lookup requires billing access.</Alert>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            link.mutate();
          }}
        >
          <ErrorMessage error={link.error || bills.error} />
          <Field label="Eligible bill" htmlFor="ins-link-bill">
            <Select
              id="ins-link-bill"
              required
              value={billId}
              onChange={(e) => setBillId(e.target.value)}
            >
              <option value="">Choose finalized or partially paid bill</option>
              {eligible.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} · Balance {inrRupees(b.balanceAmount)}
                </option>
              ))}
            </Select>
          </Field>
          {!bills.isPending && eligible.length === 0 && (
            <p className="text-xs text-ink-500">
              No finalized or partially paid bills found for this patient in {claim.branch.name}.
            </p>
          )}
          <Button type="submit" disabled={link.isPending || !billId}>
            Link bill
          </Button>
        </form>
      )}
    </Card>
  );
}

export function ClaimDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { canManage, canSettle } = useInsuranceAccess();
  const claim = useQuery({
    queryKey: ['insurance', 'claim', id],
    queryFn: () => insuranceApi.claim(id),
  });
  const [stage, setStage] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState(newRequestKey);

  const update = useMutation({
    mutationFn: () => {
      if (stage === 'paid') {
        const body = {};
        if (amount.trim()) body.paidAmount = amount.trim();
        if (reference.trim()) body.reference = reference.trim();
        if (note.trim()) body.note = note.trim();
        return insuranceApi.settle(id, body, key);
      }
      const body = { stage };
      if (stage === 'approved' && amount.trim()) body.approvedAmount = amount.trim();
      if (note.trim()) body.note = note.trim();
      return insuranceApi.updateStage(id, body);
    },
    onSuccess: () => {
      setStage('');
      setAmount('');
      setNote('');
      setReference('');
      setKey(newRequestKey());
      qc.invalidateQueries({ queryKey: ['insurance'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
    },
  });

  if (claim.isPending) return <Spinner />;
  if (claim.error) return <ErrorMessage error={claim.error} />;
  const c = claim.data;
  const nextStages = (NEXT_STAGES[c.stage] ?? []).filter((s) =>
    s === 'paid' ? canSettle : canManage,
  );
  const canLinkBill = !c.bill && canManage && c.stage !== 'paid' && c.stage !== 'rejected';
  const settleBlocked = stage === 'paid' && !c.bill;

  return (
    <>
      <PageHeader
        title={c.claimNumber}
        description={`${c.patient.fullName} (${c.patient.patientNumber}) · ${c.insurerName}`}
        actions={
          <Link to="/insurance" className="text-sm font-semibold text-brand-700 hover:underline">
            Back to claims
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Claim summary">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt>Stage</dt>
              <dd>
                <StageBadge stage={c.stage} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Branch</dt>
              <dd>{c.branch.name}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Claimed</dt>
              <dd>{inrRupees(c.claimedAmount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Approved</dt>
              <dd>{inrRupees(c.approvedAmount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Paid</dt>
              <dd>{inrRupees(c.paidAmount)}</dd>
            </div>
            {c.policyNumber && (
              <div className="flex justify-between">
                <dt>Policy #</dt>
                <dd>{c.policyNumber}</dd>
              </div>
            )}
            {c.bill && (
              <div className="flex justify-between">
                <dt>Linked bill</dt>
                <dd>
                  <Link
                    to={`/billing/bills/${c.bill.id}`}
                    className="text-brand-700 hover:underline"
                  >
                    {c.bill.billNumber}
                  </Link>
                </dd>
              </div>
            )}
          </dl>
        </Card>
        {canLinkBill && <LinkBillCard claim={c} />}
        {nextStages.length > 0 && (
          <Card title="Update stage">
            <ErrorMessage error={update.error} />
            {settleBlocked && (
              <div className="mb-3">
                <Alert tone="amber">
                  Link a finalized or partially paid bill before marking this claim paid.
                </Alert>
              </div>
            )}
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                update.mutate();
              }}
            >
              <Field label="Next stage" htmlFor="ins-stage">
                <Select
                  id="ins-stage"
                  required
                  value={stage}
                  onChange={(e) => {
                    setStage(e.target.value);
                    setAmount('');
                    setNote('');
                    setReference('');
                  }}
                >
                  <option value="">Choose stage</option>
                  {nextStages.map((s) => (
                    <option key={s} value={s}>
                      {CLAIM_STAGE[s].label}
                    </option>
                  ))}
                </Select>
              </Field>
              {(stage === 'approved' || stage === 'paid') && (
                <Field
                  label={stage === 'approved' ? 'Approved amount (₹)' : 'Paid amount (₹)'}
                  htmlFor="ins-stage-amt"
                >
                  <Input
                    id="ins-stage-amt"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
              )}
              {stage === 'paid' && (
                <Field label="Settlement reference (optional)" htmlFor="ins-stage-ref">
                  <Input
                    id="ins-stage-ref"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
              )}
              <Field label="Note / reason" htmlFor="ins-stage-note">
                <Input
                  id="ins-stage-note"
                  required={stage === 'query_raised' || stage === 'rejected'}
                  minLength={stage === 'query_raised' || stage === 'rejected' ? 3 : undefined}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
              <Button type="submit" disabled={update.isPending || !stage || settleBlocked}>
                Save update
              </Button>
            </form>
          </Card>
        )}
      </div>
      <div className="mt-6">
        <Card title="Claim timeline">
          {c.events.length === 0 ? (
            <Alert tone="amber">No events recorded yet.</Alert>
          ) : (
            <ul className="divide-y divide-ink-100 text-sm">
              {c.events.map((e) => (
                <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    <StageBadge stage={e.toStage} />
                    {e.note ? ` · ${e.note}` : ''}
                    {e.amount ? ` (${inrRupees(e.amount)})` : ''}
                  </span>
                  <span className="text-xs text-ink-500">
                    {e.actor ?? 'Staff'} · {formatDateTime(e.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
