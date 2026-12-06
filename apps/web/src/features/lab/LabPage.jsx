import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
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
  Select,
  Spinner,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { inrRupees, paiseToRupees, rupeesToPaise } from '@/lib/money';
import {
  KIND,
  MODALITY,
  ORDER_STATUS,
  PRIORITY,
  labApi,
  newRequestKey,
  useLabAccess,
  useRefreshLab,
} from './lab-api';

export const StatusBadge = ({ status }) => (
  <Badge tone={ORDER_STATUS[status]?.tone}>{ORDER_STATUS[status]?.label ?? status}</Badge>
);
export const PriorityBadge = ({ priority }) => (
  <Badge tone={PRIORITY[priority]?.tone}>{PRIORITY[priority]?.label ?? priority}</Badge>
);

const TABS = [
  ['worklist', 'Worklist', () => true],
  ['order', 'New order', (a) => a.canOrder],
  ['tests', 'Test catalogue', () => true],
];

/** Lab & radiology (HMS P5): worklist, ordering (billed automatically) and the test catalogue. */
export function LabPage() {
  const access = useLabAccess();
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter(([, , show]) => show(access));
  const asked = params.get('tab');
  const tab = tabs.some(([k]) => k === asked) ? asked : 'worklist';
  return (
    <>
      <PageHeader
        title="Lab & radiology"
        description="Tests ordered for patients, samples, results and release. Each test ordered is added to the patient's bill."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Lab sections">
        {tabs.map(([k, label]) => (
          <Button
            key={k}
            role="tab"
            aria-selected={tab === k}
            variant={tab === k ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setParams(k === 'worklist' ? {} : { tab: k })}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === 'worklist' && <Worklist />}
      {tab === 'order' && <OrderForm />}
      {tab === 'tests' && <Catalogue />}
    </>
  );
}

// -------------------------------------------------------------------------------- worklist
const STATUS_FILTERS = [
  ['open', 'Open (not released)'],
  ['ordered', 'Ordered'],
  ['sample_collected', 'Sample collected'],
  ['in_progress', 'In progress'],
  ['resulted', 'Result entered'],
  ['released', 'Released'],
  ['cancelled', 'Cancelled'],
  ['all', 'All orders'],
];

function Worklist() {
  const { canSeeResults } = useLabAccess();
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');
  const orders = useQuery({
    queryKey: ['lab', 'orders', status, kind],
    queryFn: () => labApi.orders({ status, kind }),
  });
  const counts = orders.data?.counts ?? {};
  return (
    <Card
      title="Orders"
      actions={
        <span className="flex flex-wrap gap-2">
          <Select
            aria-label="Show orders"
            className="w-52"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {STATUS_FILTERS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Lab or radiology"
            className="w-40"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">Lab and radiology</option>
            <option value="lab">Lab</option>
            <option value="radiology">Radiology</option>
          </Select>
        </span>
      }
    >
      <p className="mb-3 flex flex-wrap gap-2 text-xs text-ink-600" aria-label="Orders by status">
        {Object.entries(ORDER_STATUS).map(([s, { label }]) => (
          <span key={s}>
            {label}: <strong>{counts[s] ?? 0}</strong>
          </span>
        ))}
      </p>
      {orders.isPending && <Spinner />}
      <ErrorMessage error={orders.error} />
      {orders.data?.data.length === 0 && <p className="text-sm text-ink-500">No orders to show.</p>}
      {orders.data?.data.length > 0 && (
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">Test</th>
              <th className="py-2 pr-3">Patient</th>
              <th className="py-2 pr-3">Priority</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Ordered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {orders.data.data.map((o) => (
              <tr key={o.id}>
                <td className="py-2 pr-3">
                  <Link
                    to={`/lab/orders/${o.id}`}
                    className="font-semibold text-brand-700 hover:underline"
                  >
                    {o.test.name}
                  </Link>
                  <span className="block text-xs text-ink-500">
                    {KIND[o.kind]} · {o.test.code}
                  </span>
                </td>
                <td className="py-2 pr-3">
                  {o.patient.fullName}
                  <span className="block text-xs text-ink-500">{o.patient.patientNumber}</span>
                </td>
                <td className="py-2 pr-3">
                  <PriorityBadge priority={o.priority} />
                </td>
                <td className="py-2 pr-3">
                  <span className="flex flex-wrap gap-1">
                    <StatusBadge status={o.status} />
                    {canSeeResults && o.abnormalCount > 0 && (
                      <Badge tone="red">{o.abnormalCount} abnormal</Badge>
                    )}
                  </span>
                </td>
                <td className="py-2 pr-3 text-xs">
                  {formatDateTime(o.orderedAt)}
                  {o.orderedBy && <span className="block text-ink-500">{o.orderedBy}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------------------- ordering
function PatientSearch({ value, onChange }) {
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['patients', 'search', term],
    queryFn: () => labApi.searchPatients(term),
    enabled: term.trim().length >= 2,
  });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-outline px-3 py-2 text-sm">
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
        id="lab-patient"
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
              className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-ink-50"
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

function OrderForm() {
  const { auth } = useLabAccess();
  const refresh = useRefreshLab();
  // Opened from a consultation (HMS P7): patient, visit and branch come prefilled.
  const [params] = useSearchParams();
  const presetId = params.get('patientId');
  const presetEncounter = params.get('encounterId') || undefined;
  const preset = useQuery({
    queryKey: ['patient', presetId],
    queryFn: () => labApi.patient(presetId),
    enabled: Boolean(presetId),
  });
  const [picked, setPicked] = useState(null);
  const [presetDismissed, setPresetDismissed] = useState(false);
  const patient = picked ?? (presetDismissed ? null : (preset.data ?? null));
  const setPatient = (p) => {
    setPicked(p);
    if (!p) setPresetDismissed(true);
  };
  const [chosen, setChosen] = useState([]);
  const [priority, setPriority] = useState('routine');
  const [branchId, setBranchId] = useState(params.get('branchId') ?? '');
  const [done, setDone] = useState(null);
  // One key per order form: a double click or a retry after a lost reply orders once.
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const tests = useQuery({ queryKey: ['lab', 'tests', 'active'], queryFn: () => labApi.tests() });
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: labApi.branches,
    enabled: auth.can('branches.read'),
  });
  const branchList = branches.data?.data ?? [];
  const branch = branchId || branchList[0]?.id || auth.me.branchIds?.[0];
  const offered = (tests.data?.data ?? []).filter((t) => !t.branch || t.branch.id === branch);
  const save = useMutation({
    mutationFn: (body) => labApi.createOrders(body, requestKey),
    onSuccess: (result) => {
      setDone(result.data);
      setChosen([]);
      setRequestKey(newRequestKey());
      refresh();
    },
  });
  const toggle = (id) =>
    setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const totalPaise = offered
    .filter((t) => chosen.includes(t.id))
    .reduce((sum, t) => sum + BigInt(rupeesToPaise(t.price) ?? 0), 0n);
  const submit = () => {
    setDone(null);
    const encounterId = !picked && presetEncounter ? presetEncounter : undefined;
    save.mutate({
      patientId: patient.id,
      branchId: branch,
      testIds: chosen,
      priority,
      ...(encounterId ? { encounterId } : {}),
    });
  };
  return (
    <Card title="Order tests for a patient">
      {done?.length > 0 && (
        <Alert tone="green">
          Ordered {done.length} {done.length === 1 ? 'test' : 'tests'} for{' '}
          {done[0].patient.fullName}. Added to bill{' '}
          {auth.can('billing.read') ? (
            <Link className="font-semibold underline" to={`/billing/bills/${done[0].bill.id}`}>
              {done[0].bill.billNumber}
            </Link>
          ) : (
            <strong>{done[0].bill.billNumber}</strong>
          )}
          .
        </Alert>
      )}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Patient" htmlFor="lab-patient">
          <PatientSearch value={patient} onChange={setPatient} />
        </Field>
        {branchList.length > 1 && (
          <Field label="Branch" htmlFor="lab-branch">
            <Select id="lab-branch" value={branch} onChange={(e) => setBranchId(e.target.value)}>
              {branchList.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-800">Tests</legend>
          {tests.isPending && <Spinner />}
          <ErrorMessage error={tests.error} />
          {['lab', 'radiology'].map((kind) => {
            const list = offered.filter((t) => t.kind === kind);
            if (!list.length) return null;
            return (
              <div key={kind} className="mb-3">
                <p className="text-xs font-semibold uppercase text-ink-500">{KIND[kind]}</p>
                <div className="mt-1 grid gap-1 sm:grid-cols-2">
                  {list.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={chosen.includes(t.id)}
                        onChange={() => toggle(t.id)}
                      />
                      <span>
                        {t.name} <span className="text-xs text-ink-500">{inrRupees(t.price)}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </fieldset>
        <Field label="Priority" htmlFor="lab-priority">
          <Select id="lab-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="routine">Routine</option>
            <option value="urgent">Urgent</option>
          </Select>
        </Field>
        <p className="text-xs text-ink-500">
          {chosen.length > 0 &&
            `${chosen.length} chosen, ${inrRupees(paiseToRupees(totalPaise))}. `}
          Each test goes on the patient&apos;s open bill with GST from the approved tax rule.
        </p>
        <Button type="submit" disabled={!patient || !chosen.length || !branch || save.isPending}>
          Order tests
        </Button>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------------------- catalogue
function Catalogue() {
  const { canManage } = useLabAccess();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [status, setStatus] = useState('active');
  const tests = useQuery({
    queryKey: ['lab', 'tests', status],
    queryFn: () => labApi.tests({ status }),
  });
  return (
    <div className="space-y-6">
      {adding && canManage && <NewTestForm onClose={() => setAdding(false)} />}
      {editing && canManage && <EditTestForm test={editing} onClose={() => setEditing(null)} />}
      <Card
        title="Tests"
        actions={
          <span className="flex flex-wrap gap-2">
            <Select
              aria-label="Show tests"
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="active">Offered</option>
              <option value="inactive">Switched off</option>
              <option value="all">All tests</option>
            </Select>
            {canManage && !adding && <Button onClick={() => setAdding(true)}>Add test</Button>}
          </span>
        }
      >
        {tests.isPending && <Spinner />}
        <ErrorMessage error={tests.error} />
        {tests.data?.data.length === 0 && <p className="text-sm text-ink-500">No tests.</p>}
        {tests.data?.data.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Test</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Sample / modality</th>
                <th className="py-2 pr-3">Result fields</th>
                <th className="py-2 pr-3 text-right">Price</th>
                {canManage && <th className="py-2 pr-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {tests.data.data.map((t) => (
                <tr key={t.id}>
                  <td className="py-2 pr-3">
                    <span className="font-semibold">{t.name}</span>
                    <span className="block text-xs text-ink-500">
                      {t.code}
                      {t.branch ? ` · ${t.branch.name} only` : ''}
                      {t.active ? '' : ' · switched off'}
                    </span>
                  </td>
                  <td className="py-2 pr-3">{KIND[t.kind]}</td>
                  <td className="py-2 pr-3">
                    {t.kind === 'lab' ? (t.sampleType ?? '—') : (MODALITY[t.modality] ?? '—')}
                  </td>
                  <td className="py-2 pr-3 text-xs">
                    {t.kind === 'lab'
                      ? t.parameters.map((p) => p.name).join(', ') || 'Comment only'
                      : 'Findings and impression'}
                  </td>
                  <td className="py-2 pr-3 text-right">{inrRupees(t.price)}</td>
                  {canManage && (
                    <td className="py-2 pr-3 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Edit ${t.name}`}
                        onClick={() => setEditing(t)}
                      >
                        Edit
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

const emptyParam = () => ({
  name: '',
  unit: '',
  valueType: 'numeric',
  refLow: '',
  refHigh: '',
  refText: '',
});
const BOUND = /^-?\d{1,10}(\.\d{1,4})?$/;

/** Parameter rows typed by a person -> API shape, or a problem sentence. */
function parameterBody(rows) {
  const out = [];
  for (const p of rows) {
    if (!p.name.trim()) continue;
    for (const b of [p.refLow, p.refHigh]) {
      if (b.trim() && !BOUND.test(b.trim()))
        return { problem: `Range of ${p.name}: enter numbers` };
    }
    const numeric = p.valueType === 'numeric';
    out.push({
      name: p.name.trim(),
      unit: p.unit.trim() || null,
      valueType: p.valueType,
      refLow: numeric && p.refLow.trim() ? p.refLow.trim() : null,
      refHigh: numeric && p.refHigh.trim() ? p.refHigh.trim() : null,
      refText: p.refText.trim() || null,
    });
  }
  return { parameters: out };
}

function ParameterRows({ rows, setRows }) {
  const set = (i, k) => (e) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  return (
    <fieldset className="sm:col-span-2 lg:col-span-4">
      <legend className="mb-1 text-sm font-semibold text-ink-800">Result fields</legend>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-6">
            <Input
              aria-label={`Field ${i + 1} name`}
              placeholder="Name"
              value={r.name}
              onChange={set(i, 'name')}
            />
            <Input
              aria-label={`Field ${i + 1} unit`}
              placeholder="Unit"
              value={r.unit}
              onChange={set(i, 'unit')}
            />
            <Select
              aria-label={`Field ${i + 1} type`}
              value={r.valueType}
              onChange={set(i, 'valueType')}
            >
              <option value="numeric">Number</option>
              <option value="text">Text</option>
            </Select>
            <Input
              aria-label={`Field ${i + 1} low`}
              placeholder="Low"
              inputMode="decimal"
              disabled={r.valueType !== 'numeric'}
              value={r.refLow}
              onChange={set(i, 'refLow')}
            />
            <Input
              aria-label={`Field ${i + 1} high`}
              placeholder="High"
              inputMode="decimal"
              disabled={r.valueType !== 'numeric'}
              value={r.refHigh}
              onChange={set(i, 'refHigh')}
            />
            <Input
              aria-label={`Field ${i + 1} range as printed`}
              placeholder="Range as printed"
              value={r.refText}
              onChange={set(i, 'refText')}
            />
          </div>
        ))}
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="mt-2"
        onClick={() => setRows([...rows, emptyParam()])}
      >
        Add a field
      </Button>
    </fieldset>
  );
}

function NewTestForm({ onClose }) {
  const refresh = useRefreshLab();
  const [form, setForm] = useState({
    code: '',
    name: '',
    kind: 'lab',
    sampleType: '',
    modality: 'xray',
    price: '',
  });
  const [rows, setRows] = useState([emptyParam()]);
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: labApi.addTest,
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = () => {
    const paise = rupeesToPaise(form.price);
    if (paise === null) return setProblem('Enter the price in rupees, e.g. 350');
    const lab = form.kind === 'lab';
    const params = lab ? parameterBody(rows) : { parameters: [] };
    if (params.problem) return setProblem(params.problem);
    setProblem(null);
    save.mutate({
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      kind: form.kind,
      price: paiseToRupees(paise),
      ...(lab
        ? { sampleType: form.sampleType.trim() || null, parameters: params.parameters }
        : { modality: form.modality }),
    });
  };
  return (
    <Card title="Add a test">
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Code" htmlFor="test-code" hint="2–20 capital letters, digits or -">
          <Input id="test-code" required maxLength={20} value={form.code} onChange={set('code')} />
        </Field>
        <Field label="Name" htmlFor="test-name">
          <Input
            id="test-name"
            required
            minLength={2}
            maxLength={120}
            value={form.name}
            onChange={set('name')}
          />
        </Field>
        <Field label="Type" htmlFor="test-kind">
          <Select id="test-kind" value={form.kind} onChange={set('kind')}>
            <option value="lab">Lab</option>
            <option value="radiology">Radiology</option>
          </Select>
        </Field>
        {form.kind === 'lab' ? (
          <Field label="Sample (optional)" htmlFor="test-sample">
            <Input
              id="test-sample"
              placeholder="Blood (EDTA)"
              maxLength={60}
              value={form.sampleType}
              onChange={set('sampleType')}
            />
          </Field>
        ) : (
          <Field label="Modality" htmlFor="test-modality">
            <Select id="test-modality" value={form.modality} onChange={set('modality')}>
              {Object.entries(MODALITY).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Price (₹)" htmlFor="test-price">
          <Input
            id="test-price"
            inputMode="decimal"
            required
            value={form.price}
            onChange={set('price')}
          />
        </Field>
        {form.kind === 'lab' && <ParameterRows rows={rows} setRows={setRows} />}
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={save.isPending}>
            Save test
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function EditTestForm({ test, onClose }) {
  const refresh = useRefreshLab();
  const [name, setName] = useState(test.name);
  const [price, setPrice] = useState(test.price);
  const [rows, setRows] = useState(
    test.parameters.map((p) => ({
      name: p.name,
      unit: p.unit ?? '',
      valueType: p.valueType,
      refLow: p.refLow ?? '',
      refHigh: p.refHigh ?? '',
      refText: p.refText ?? '',
    })),
  );
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: (body) => labApi.updateTest(test.id, body),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const submit = (extra = {}) => {
    const paise = rupeesToPaise(price);
    if (paise === null) return setProblem('Enter the price in rupees, e.g. 350');
    const params = test.kind === 'lab' ? parameterBody(rows) : {};
    if (params.problem) return setProblem(params.problem);
    setProblem(null);
    save.mutate({
      name: name.trim(),
      price: paiseToRupees(paise),
      ...(test.kind === 'lab' ? { parameters: params.parameters } : {}),
      ...extra,
    });
  };
  return (
    <Card title={`Edit ${test.code}`}>
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name" htmlFor="edit-name">
          <Input id="edit-name" required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Price (₹)" htmlFor="edit-price" hint="Applies to new orders only.">
          <Input
            id="edit-price"
            inputMode="decimal"
            required
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        {test.kind === 'lab' && <ParameterRows rows={rows} setRows={setRows} />}
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={save.isPending}>
            Save changes
          </Button>
          <Button variant="danger" onClick={() => save.mutate({ active: !test.active })}>
            {test.active ? 'Switch off' : 'Switch on'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
