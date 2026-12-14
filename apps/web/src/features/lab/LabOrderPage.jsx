import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Spinner,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { inrRupees } from '@/lib/money';
import { FLAG, KIND, MODALITY, labApi, useLabAccess, useRefreshLab } from './lab-api';
import { PriorityBadge, StatusBadge } from './LabPage';

const textareaClass =
  'block w-full rounded-xl border border-field bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-[3px] focus:ring-reward';

export const FlagBadge = ({ flag }) =>
  flag ? <Badge tone={FLAG[flag]?.tone}>{FLAG[flag]?.label ?? flag}</Badge> : null;

const rangeOf = (p) =>
  p.refText ??
  (p.refLow !== null && p.refHigh !== null
    ? `${Number(p.refLow)}–${Number(p.refHigh)}`
    : p.refLow !== null
      ? `≥ ${Number(p.refLow)}`
      : p.refHigh !== null
        ? `≤ ${Number(p.refHigh)}`
        : '—');

/** Screen preview only: the API computes and stores the flag. */
function previewFlag(p, value) {
  const v = String(value ?? '').trim();
  if (p.valueType !== 'numeric' || !/^-?\d+(\.\d+)?$/.test(v)) return null;
  if (p.refLow === null && p.refHigh === null) return null;
  if (p.refLow !== null && Number(v) < Number(p.refLow)) return 'low';
  if (p.refHigh !== null && Number(v) > Number(p.refHigh)) return 'high';
  return 'normal';
}

const ACTION_LABEL = {
  collect: 'Collect sample',
  start: 'Start processing',
  release: 'Release result',
};
// Releasing is final; the question names who entered the result, so the releaser checks it.
const releaseQuestion = (enteredBy) =>
  `Release this result${enteredBy ? ` entered by ${enteredBy}` : ''}? It cannot be changed after release; a correction needs a new order.`;

/** One lab or radiology order: its steps, the result (clinical staff only), release, cancel. */
export function LabOrderPage() {
  const { id } = useParams();
  const access = useLabAccess();
  const refresh = useRefreshLab();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState(null);
  const order = useQuery({ queryKey: ['lab', 'order', id], queryFn: () => labApi.order(id) });
  const act = useMutation({
    mutationFn: (action) => labApi.act(id, action),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: () => labApi.cancel(id, reason.trim()),
    onSuccess: (result) => {
      setNote(result.billing?.note ?? null);
      setCancelling(false);
      refresh();
    },
  });
  if (order.isPending) return <Spinner />;
  if (order.error) return <ErrorMessage error={order.error} />;
  const o = order.data;
  const can = (action) => o.actions.includes(action);
  const stepActions = [
    can('collect') && access.canProcess && 'collect',
    can('start') && access.canProcess && 'start',
    can('release') && access.canRelease && 'release',
  ].filter(Boolean);
  return (
    <>
      <PageHeader
        title={o.test.name}
        description={`${KIND[o.kind]} · ${o.test.code}${
          o.kind === 'lab' && o.test.sampleType ? ` · ${o.test.sampleType}` : ''
        }${o.kind === 'radiology' && o.test.modality ? ` · ${MODALITY[o.test.modality]}` : ''}`}
        actions={
          <Link to="/lab" className="text-sm font-semibold text-brand-700 hover:underline">
            Back to the worklist
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <StatusBadge status={o.status} />
        <PriorityBadge priority={o.priority} />
        {access.canSeeResults && o.abnormalCount > 0 && (
          <Badge tone="red">{o.abnormalCount} abnormal</Badge>
        )}
      </div>
      {note && <Alert tone="amber">{note}</Alert>}
      <ErrorMessage error={act.error} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Order">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-ink-500">Patient</dt>
            <dd>
              {o.patient.fullName} <span className="text-ink-500">{o.patient.patientNumber}</span>
            </dd>
            <dt className="text-ink-500">Branch</dt>
            <dd>{o.branch.name}</dd>
            <dt className="text-ink-500">Ordered</dt>
            <dd>
              {formatDateTime(o.orderedAt)}
              {o.orderedBy ? ` by ${o.orderedBy}` : ''}
            </dd>
            {o.sampleCollectedAt && (
              <>
                <dt className="text-ink-500">Sample</dt>
                <dd>
                  {formatDateTime(o.sampleCollectedAt)}
                  {o.sampleCollectedBy ? ` by ${o.sampleCollectedBy}` : ''}
                </dd>
              </>
            )}
            {o.releasedAt && (
              <>
                <dt className="text-ink-500">Released</dt>
                <dd>
                  {formatDateTime(o.releasedAt)}
                  {o.releasedBy ? ` by ${o.releasedBy}` : ''}
                </dd>
              </>
            )}
            {o.cancelledAt && (
              <>
                <dt className="text-ink-500">Cancelled</dt>
                <dd>
                  {formatDateTime(o.cancelledAt)}
                  {o.cancelledBy ? ` by ${o.cancelledBy}` : ''}: {o.cancelReason}
                </dd>
              </>
            )}
            <dt className="text-ink-500">Bill</dt>
            <dd>
              {access.auth.can('billing.read') ? (
                <Link className="text-brand-700 underline" to={`/billing/bills/${o.bill.id}`}>
                  {o.bill.billNumber}
                </Link>
              ) : (
                o.bill.billNumber
              )}{' '}
              {o.bill.lineTotal ? inrRupees(o.bill.lineTotal) : '(charge removed)'}
            </dd>
          </dl>
          {(stepActions.length > 0 || (can('cancel') && access.canOrder)) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {stepActions.map((a) => (
                <Button
                  key={a}
                  disabled={act.isPending}
                  onClick={() =>
                    // Releasing is final (corrections need a new order), so it asks first.
                    (a !== 'release' || window.confirm(releaseQuestion(o.result?.enteredBy))) &&
                    act.mutate(a)
                  }
                >
                  {ACTION_LABEL[a]}
                </Button>
              ))}
              {can('cancel') && access.canOrder && !cancelling && (
                <Button variant="danger" onClick={() => setCancelling(true)}>
                  Cancel order
                </Button>
              )}
            </div>
          )}
          {cancelling && (
            <form
              className="mt-4 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                cancel.mutate();
              }}
            >
              <ErrorMessage error={cancel.error} />
              <Field label="Reason for cancelling" htmlFor="cancel-reason">
                <Input
                  id="cancel-reason"
                  required
                  minLength={3}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" variant="danger" disabled={cancel.isPending}>
                  Confirm cancel
                </Button>
                <Button variant="secondary" onClick={() => setCancelling(false)}>
                  Keep order
                </Button>
              </div>
            </form>
          )}
        </Card>
        <ResultCard order={o} />
      </div>
    </>
  );
}

function ResultCard({ order: o }) {
  const access = useLabAccess();
  const entering = o.actions.includes('result') && access.canProcess;
  if (!access.canSeeResults) {
    return (
      <Card title="Result">
        <p className="text-sm text-ink-600">
          {o.hasResult ? 'A result has been entered. ' : ''}Result values are shown to clinical and
          lab staff only.
        </p>
      </Card>
    );
  }
  if (entering) {
    return o.kind === 'lab' ? <LabResultForm order={o} /> : <RadiologyForm order={o} />;
  }
  if (!o.result) {
    return (
      <Card title="Result">
        <p className="text-sm text-ink-500">No result yet.</p>
      </Card>
    );
  }
  return (
    <Card title={o.status === 'released' ? 'Released result' : 'Result'}>
      <ResultView order={o} />
      {o.result.enteredBy && (
        <p className="mt-3 text-xs text-ink-500">
          Entered by {o.result.enteredBy} · {formatDateTime(o.result.enteredAt)}
        </p>
      )}
      {o.status === 'released' && (
        <p className="mt-3 text-xs text-ink-500">
          A released result cannot be changed. For a correction, order the test again.
        </p>
      )}
    </Card>
  );
}

function ResultView({ order: o }) {
  const r = o.result;
  if (o.kind === 'radiology') {
    return (
      <div className="space-y-3 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase text-ink-500">Findings</p>
          <p className="whitespace-pre-line">{r.findings}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-ink-500">Impression</p>
          <p className="whitespace-pre-line">{r.impression}</p>
        </div>
      </div>
    );
  }
  return (
    <>
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="text-xs uppercase text-ink-500">
          <tr>
            <th className="py-2 pr-3">Parameter</th>
            <th className="py-2 pr-3">Value</th>
            <th className="py-2 pr-3">Reference</th>
            <th className="py-2 pr-3">Flag</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {r.values.map((v) => (
            <tr key={v.parameterId}>
              <td className="py-2 pr-3">{v.name}</td>
              <td className={`py-2 pr-3 ${v.abnormal ? 'font-bold' : ''}`}>
                {v.value} {v.unit}
              </td>
              <td className="py-2 pr-3 text-xs">{rangeOf(v)}</td>
              <td className="py-2 pr-3">
                <FlagBadge flag={v.flag} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.comment && <p className="mt-3 text-sm">Comment: {r.comment}</p>}
    </>
  );
}

function useTestParameters(testId) {
  return useQuery({
    queryKey: ['lab', 'test', testId],
    queryFn: () => labApi.test(testId),
    select: (t) => t.parameters,
  });
}

function LabResultForm({ order: o }) {
  const refresh = useRefreshLab();
  const params = useTestParameters(o.test.id);
  const earlier = Object.fromEntries((o.result?.values ?? []).map((v) => [v.parameterId, v]));
  const [entry, setEntry] = useState(() =>
    Object.fromEntries(
      Object.values(earlier).map((v) => [
        v.parameterId,
        { value: v.value, abnormal: v.flag === 'abnormal' },
      ]),
    ),
  );
  const [comment, setComment] = useState(o.result?.comment ?? '');
  const save = useMutation({
    mutationFn: (body) => labApi.saveResult(o.id, body),
    onSuccess: refresh,
  });
  if (params.isPending) return <Spinner />;
  const list = params.data ?? [];
  const set = (pid, patch) => setEntry({ ...entry, [pid]: { ...entry[pid], ...patch } });
  const submit = () =>
    save.mutate({
      values: list.map((p) => ({
        parameterId: p.id,
        value: entry[p.id]?.value ?? '',
        ...(p.valueType === 'text' ? { abnormal: Boolean(entry[p.id]?.abnormal) } : {}),
      })),
      comment: comment.trim() || null,
    });
  return (
    <Card title={o.status === 'resulted' ? 'Result (not released yet)' : 'Enter result'}>
      {o.status === 'resulted' && (
        <Alert tone="amber">Entered, not released. You can still correct it.</Alert>
      )}
      <ErrorMessage error={save.error || params.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">Parameter</th>
              <th className="py-2 pr-3">Value</th>
              <th className="py-2 pr-3">Reference</th>
              <th className="py-2 pr-3">Flag</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {list.map((p) => {
              const value = entry[p.id]?.value ?? '';
              const flag =
                p.valueType === 'text'
                  ? entry[p.id]?.abnormal
                    ? 'abnormal'
                    : null
                  : previewFlag(p, value);
              return (
                <tr key={p.id}>
                  <td className="py-2 pr-3">
                    <label htmlFor={`value-${p.id}`}>{p.name}</label>
                  </td>
                  <td className="py-2 pr-3">
                    <span className="flex items-center gap-2">
                      <Input
                        id={`value-${p.id}`}
                        className="w-32"
                        inputMode={p.valueType === 'numeric' ? 'decimal' : undefined}
                        required
                        maxLength={60}
                        value={value}
                        onChange={(e) => set(p.id, { value: e.target.value })}
                      />
                      <span className="text-xs text-ink-500">{p.unit}</span>
                    </span>
                    {p.valueType === 'text' && (
                      <label className="mt-1 flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          checked={Boolean(entry[p.id]?.abnormal)}
                          onChange={(e) => set(p.id, { abnormal: e.target.checked })}
                        />
                        Abnormal
                      </label>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-xs">{rangeOf(p)}</td>
                  <td className="py-2 pr-3">
                    <FlagBadge flag={flag} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Field label="Comment (optional)" htmlFor="result-comment">
          <textarea
            id="result-comment"
            rows={2}
            maxLength={2000}
            className={textareaClass}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={save.isPending}>
          Save result
        </Button>
      </form>
    </Card>
  );
}

function RadiologyForm({ order: o }) {
  const refresh = useRefreshLab();
  const [findings, setFindings] = useState(o.result?.findings ?? '');
  const [impression, setImpression] = useState(o.result?.impression ?? '');
  const save = useMutation({
    mutationFn: (body) => labApi.saveResult(o.id, body),
    onSuccess: refresh,
  });
  return (
    <Card title={o.status === 'resulted' ? 'Report (not released yet)' : 'Write the report'}>
      {o.status === 'resulted' && (
        <Alert tone="amber">Entered, not released. You can still correct it.</Alert>
      )}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ findings: findings.trim(), impression: impression.trim() });
        }}
      >
        <Field label="Findings" htmlFor="rad-findings">
          <textarea
            id="rad-findings"
            rows={6}
            required
            maxLength={8000}
            className={textareaClass}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
          />
        </Field>
        <Field label="Impression" htmlFor="rad-impression">
          <textarea
            id="rad-impression"
            rows={3}
            required
            maxLength={2000}
            className={textareaClass}
            value={impression}
            onChange={(e) => setImpression(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={save.isPending}>
          Save report
        </Button>
      </form>
    </Card>
  );
}
