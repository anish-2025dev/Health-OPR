import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { inrRupees } from '@/lib/money';
import { useShowMore } from '@/lib/use-show-more';
import { ShowMoreButton } from '@/components/ShowMore';
import { normalizePrice, usePharmacyAccess, useRefreshPharmacy } from './pharmacy-hooks';
import {
  EXPIRY_STATUS,
  FORMS,
  STOCK_LEVEL,
  itemLabel,
  newRequestKey,
  pharmacyApi,
} from './pharmacy-api';
import { PrescriptionsToDispense } from '@/features/clinical/PrescriptionsToDispense';

export const StockBadge = ({ level }) => (
  <Badge tone={STOCK_LEVEL[level]?.tone}>{STOCK_LEVEL[level]?.label ?? level}</Badge>
);
export const ExpiryBadge = ({ status, date }) => (
  <Badge tone={EXPIRY_STATUS[status]?.tone}>
    {EXPIRY_STATUS[status]?.label ?? status}
    {date ? ` · ${date}` : ''}
  </Badge>
);

const wholeNumber = (value) => (/^\d{1,6}$/.test(String(value).trim()) ? Number(value) : null);

const TABS = [
  ['stock', 'Stock', () => true],
  ['dispense', 'Dispense', (a) => a.canDispense],
  // HMS P7: signed prescriptions (medicines only, never the consultation note).
  ['prescriptions', 'Prescriptions', (a) => a.auth.can('prescriptions.read')],
  ['receive', 'Receive stock', (a) => a.canManage],
  ['alerts', 'Alerts', () => true],
];

/** Pharmacy (HMS P4): stock, dispensing to patients, receiving batches and stock alerts. */
export function PharmacyPage() {
  const access = usePharmacyAccess();
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter(([, , show]) => show(access));
  const asked = params.get('tab');
  const tab = tabs.some(([k]) => k === asked) ? asked : 'stock';
  const qc = useQueryClient();
  const refresh = useRefreshPharmacy();
  return (
    <>
      <PageHeader
        title="Pharmacy"
        description="Medicine stock by batch and expiry, dispensing to patients (billed automatically), and alerts."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Pharmacy sections">
        {tabs.map(([k, label]) => (
          <Button
            key={k}
            role="tab"
            aria-selected={tab === k}
            variant={tab === k ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setParams(k === 'stock' ? {} : { tab: k })}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === 'stock' && <StockTab />}
      {tab === 'dispense' && <DispenseTab />}
      {tab === 'prescriptions' && (
        <PrescriptionsToDispense
          canDispense={access.canDispense}
          onDispensed={() => {
            refresh();
            qc.invalidateQueries({ queryKey: ['clinical'] });
          }}
        />
      )}
      {tab === 'receive' && <ReceiveForm />}
      {tab === 'alerts' && <AlertsTab />}
    </>
  );
}

// ----------------------------------------------------------------------------------- stock
function StockTab() {
  const { canManage } = usePharmacyAccess();
  const [status, setStatus] = useState('all');
  const [term, setTerm] = useState('');
  const [adding, setAdding] = useState(false);
  const q = term.trim().length >= 2 ? term.trim() : '';
  const items = useQuery({
    queryKey: ['pharmacy', 'items', status, q],
    queryFn: () => pharmacyApi.items({ status, q }),
  });
  const list = useShowMore(items.data?.data);
  return (
    <div className="space-y-6">
      {adding && canManage && <NewItemForm onClose={() => setAdding(false)} />}
      <Card
        title="Medicines"
        actions={
          <span className="flex flex-wrap gap-2">
            <Input
              aria-label="Search medicines"
              placeholder="Name or generic name"
              className="w-56"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
            <Select
              aria-label="Show medicines"
              className="w-44"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">All medicines</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
              <option value="expiring">Expiring soon</option>
              <option value="inactive">Switched off</option>
            </Select>
            {canManage && !adding && <Button onClick={() => setAdding(true)}>Add medicine</Button>}
          </span>
        }
      >
        {items.isPending && <Spinner />}
        <ErrorMessage error={items.error} />
        {items.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">No medicines to show.</p>
        )}
        {items.data?.data.length > 0 && (
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Medicine</th>
                <th className="py-2 pr-3">Form</th>
                <th className="py-2 pr-3 text-right">Usable stock</th>
                <th className="py-2 pr-3">Stock</th>
                <th className="py-2 pr-3">Next expiry</th>
                <th className="py-2 pr-3 text-right">Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {list.shown.map((i) => (
                <tr key={i.id}>
                  <td className="py-2 pr-3">
                    <Link
                      to={`/pharmacy/items/${i.id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      {itemLabel(i)}
                    </Link>
                    {i.genericName && (
                      <span className="block text-xs text-ink-500">{i.genericName}</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 capitalize">{i.form}</td>
                  <td className="py-2 pr-3 text-right">
                    {i.usableQty} {i.unit}
                    {i.expiredQty > 0 && (
                      <span className="block text-xs text-danger-700">
                        + {i.expiredQty} expired
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <span className="flex flex-wrap gap-1">
                      {i.active ? <StockBadge level={i.stockLevel} /> : <Badge>Switched off</Badge>}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    {i.nextExpiry ? (
                      i.expiringSoon ? (
                        <ExpiryBadge status="expiring" date={i.nextExpiry} />
                      ) : (
                        i.nextExpiry
                      )
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right">{inrRupees(i.salePrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ShowMoreButton hidden={list.hidden} onClick={list.more} />
      </Card>
    </div>
  );
}

function NewItemForm({ onClose }) {
  const { auth } = usePharmacyAccess();
  const refresh = useRefreshPharmacy();
  const empty = {
    name: '',
    genericName: '',
    form: 'tablet',
    strength: '',
    unit: 'tablet',
    reorderLevel: '10',
    salePrice: '',
  };
  const [item, setItem] = useState(empty);
  const [branchId, setBranchId] = useState('');
  const [problem, setProblem] = useState(null);
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: pharmacyApi.branches,
    enabled: auth.can('branches.read'),
  });
  const branchList = branches.data?.data ?? [];
  const save = useMutation({
    mutationFn: pharmacyApi.addItem,
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const set = (k) => (e) => setItem({ ...item, [k]: e.target.value });
  const submit = () => {
    const salePrice = normalizePrice(item.salePrice);
    if (salePrice === null) return setProblem('Enter the price per unit in rupees, e.g. 2.50');
    const reorderLevel = wholeNumber(item.reorderLevel);
    if (reorderLevel === null) return setProblem('The reorder level is a whole number');
    setProblem(null);
    save.mutate({
      branchId: branchId || branchList[0]?.id || auth.me.branchIds?.[0],
      name: item.name.trim(),
      genericName: item.genericName.trim() || null,
      form: item.form,
      strength: item.strength.trim() || null,
      unit: item.unit.trim() || 'unit',
      reorderLevel,
      salePrice,
    });
  };
  return (
    <Card title="Add a medicine">
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name" htmlFor="item-name">
          <Input
            id="item-name"
            required
            minLength={2}
            maxLength={120}
            value={item.name}
            onChange={set('name')}
          />
        </Field>
        <Field label="Generic name (optional)" htmlFor="item-generic">
          <Input
            id="item-generic"
            maxLength={160}
            value={item.genericName}
            onChange={set('genericName')}
          />
        </Field>
        <Field label="Form" htmlFor="item-form">
          <Select id="item-form" value={item.form} onChange={set('form')}>
            {FORMS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Strength (optional)" htmlFor="item-strength">
          <Input
            id="item-strength"
            placeholder="500 mg"
            maxLength={60}
            value={item.strength}
            onChange={set('strength')}
          />
        </Field>
        <Field label="Unit" htmlFor="item-unit" hint="What one counts: tablet, bottle, vial…">
          <Input id="item-unit" required maxLength={30} value={item.unit} onChange={set('unit')} />
        </Field>
        <Field label="Price per unit (₹)" htmlFor="item-price">
          <Input
            id="item-price"
            inputMode="decimal"
            required
            value={item.salePrice}
            onChange={set('salePrice')}
          />
        </Field>
        <Field label="Reorder level" htmlFor="item-reorder" hint="Low stock below this many units.">
          <Input
            id="item-reorder"
            inputMode="numeric"
            required
            value={item.reorderLevel}
            onChange={set('reorderLevel')}
          />
        </Field>
        {branchList.length > 1 && (
          <Field label="Branch" htmlFor="item-branch">
            <Select
              id="item-branch"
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
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={save.isPending}>
            Save medicine
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

// -------------------------------------------------------------------------------- dispense
function PatientSearch({ value, onChange }) {
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['patients', 'search', term],
    queryFn: () => pharmacyApi.searchPatients(term),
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
        id="dispense-patient"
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

function DispenseTab() {
  const { auth } = usePharmacyAccess();
  const refresh = useRefreshPharmacy();
  const [patient, setPatient] = useState(null);
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [notes, setNotes] = useState('');
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(null);
  // One key per dispense: a double click or a retry after a lost reply dispenses once.
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const items = useQuery({
    queryKey: ['pharmacy', 'items', 'all', ''],
    queryFn: () => pharmacyApi.items({ status: 'all' }),
  });
  const recent = useQuery({
    queryKey: ['pharmacy', 'dispenses'],
    queryFn: () => pharmacyApi.dispenses({ limit: 20 }),
  });
  const stocked = (items.data?.data ?? []).filter((i) => i.active && i.usableQty > 0);
  const item = stocked.find((i) => i.id === itemId);
  const save = useMutation({
    mutationFn: (body) => pharmacyApi.dispense(body, requestKey),
    onSuccess: (result) => {
      setDone(result);
      setQuantity('1');
      setNotes('');
      setRequestKey(newRequestKey());
      refresh();
    },
  });
  const submit = () => {
    const qty = wholeNumber(quantity);
    if (!qty) return setProblem('Enter a whole number of units above zero');
    setProblem(null);
    setDone(null);
    save.mutate({
      patientId: patient.id,
      itemId,
      quantity: qty,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <Card title="Dispense to a patient">
        {done && (
          <Alert tone="green">
            Dispensed {done.quantity} {done.item.unit} of {itemLabel(done.item)} to{' '}
            {done.patient.fullName}. Added to bill{' '}
            {auth.can('billing.read') ? (
              <Link className="font-semibold underline" to={`/billing/bills/${done.bill.id}`}>
                {done.bill.billNumber}
              </Link>
            ) : (
              <strong>{done.bill.billNumber}</strong>
            )}
            {done.bill.lineTotal &&
              ` (${inrRupees(done.bill.lineTotal)} incl. ${done.bill.taxRatePercent} % GST)`}
            .
          </Alert>
        )}
        {problem && <Alert>{problem}</Alert>}
        <ErrorMessage error={save.error} />
        <form
          className="mt-2 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Patient" htmlFor="dispense-patient">
            <PatientSearch value={patient} onChange={setPatient} />
          </Field>
          <Field label="Medicine" htmlFor="dispense-item">
            <Select id="dispense-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Choose a medicine</option>
              {stocked.map((i) => (
                <option key={i.id} value={i.id}>
                  {itemLabel(i)} · {i.usableQty} {i.unit} in date
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Quantity"
            htmlFor="dispense-qty"
            hint={
              item
                ? `${inrRupees(item.salePrice)} per ${item.unit}. Oldest expiry is used first; expired batches never.`
                : undefined
            }
          >
            <Input
              id="dispense-qty"
              inputMode="numeric"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </Field>
          <Field label="Note (optional)" htmlFor="dispense-notes">
            <Input
              id="dispense-notes"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
          <p className="text-xs text-ink-500">
            The charge goes on the patient&apos;s open bill with GST from the approved tax rule.
          </p>
          <Button type="submit" disabled={!patient || !itemId || save.isPending}>
            Dispense
          </Button>
        </form>
      </Card>
      <Card title="Recent dispenses">
        {recent.isPending && <Spinner />}
        <ErrorMessage error={recent.error} />
        {recent.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">Nothing dispensed yet.</p>
        )}
        {recent.data?.data.length > 0 && (
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Medicine</th>
                <th className="py-2 pr-3">Patient</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 pr-3">Bill</th>
                <th className="py-2 pr-3">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {recent.data.data.map((d) => (
                <tr key={d.id}>
                  <td className="py-2 pr-3">{itemLabel(d.item)}</td>
                  <td className="py-2 pr-3">
                    {d.patient.fullName}
                    <span className="block text-xs text-ink-500">{d.patient.patientNumber}</span>
                  </td>
                  <td className="py-2 pr-3 text-right">
                    {d.netQty ?? d.quantity}
                    {d.returnedQty > 0 && (
                      <span className="block text-xs text-ink-500">
                        {d.issuedQty ?? d.quantity} issued · {d.returnedQty} ret.
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">{d.bill.billNumber}</td>
                  <td className="py-2 pr-3">{formatDateTime(d.dispensedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// --------------------------------------------------------------------------------- receive
export function ReceiveForm({ itemId: fixedItemId, onDone }) {
  const refresh = useRefreshPharmacy();
  const empty = { batchNo: '', expiryDate: '', quantity: '', purchaseCost: '' };
  const [batch, setBatch] = useState(empty);
  const [itemId, setItemId] = useState(fixedItemId ?? '');
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(null);
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const items = useQuery({
    queryKey: ['pharmacy', 'items', 'all', ''],
    queryFn: () => pharmacyApi.items({ status: 'all' }),
    enabled: !fixedItemId,
  });
  const save = useMutation({
    mutationFn: ({ id, body }) => pharmacyApi.receive(id, body, requestKey),
    onSuccess: (result) => {
      setDone(`${batch.quantity} received in batch ${batch.batchNo} of ${itemLabel(result.item)}.`);
      setBatch(empty);
      setRequestKey(newRequestKey());
      refresh();
      onDone?.();
    },
  });
  const set = (k) => (e) => setBatch({ ...batch, [k]: e.target.value });
  const submit = () => {
    const quantity = wholeNumber(batch.quantity);
    if (!quantity) return setProblem('Enter a whole number of units above zero');
    const purchaseCost = batch.purchaseCost.trim() ? normalizePrice(batch.purchaseCost) : null;
    if (batch.purchaseCost.trim() && purchaseCost === null) {
      return setProblem('Enter the cost per unit in rupees, e.g. 1.80');
    }
    setProblem(null);
    setDone(null);
    save.mutate({
      id: itemId,
      body: {
        batchNo: batch.batchNo.trim(),
        expiryDate: batch.expiryDate,
        quantity,
        ...(purchaseCost ? { purchaseCost } : {}),
      },
    });
  };
  return (
    <Card title="Receive stock (new batch)">
      {done && <Alert tone="green">{done}</Alert>}
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!fixedItemId && (
          <Field label="Medicine" htmlFor="receive-item">
            <Select id="receive-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Choose a medicine</option>
              {(items.data?.data ?? [])
                .filter((i) => i.active)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {itemLabel(i)}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label="Batch number" htmlFor="receive-batch">
          <Input
            id="receive-batch"
            required
            maxLength={40}
            value={batch.batchNo}
            onChange={set('batchNo')}
          />
        </Field>
        <Field label="Expiry date" htmlFor="receive-expiry">
          <Input
            id="receive-expiry"
            type="date"
            required
            value={batch.expiryDate}
            onChange={set('expiryDate')}
          />
        </Field>
        <Field label="Quantity (units)" htmlFor="receive-qty">
          <Input
            id="receive-qty"
            inputMode="numeric"
            required
            value={batch.quantity}
            onChange={set('quantity')}
          />
        </Field>
        <Field label="Cost per unit (₹, optional)" htmlFor="receive-cost">
          <Input
            id="receive-cost"
            inputMode="decimal"
            value={batch.purchaseCost}
            onChange={set('purchaseCost')}
          />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={!itemId || save.isPending}>
            Receive stock
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------------- alerts
function AlertsTab() {
  const [days, setDays] = useState('60');
  const alerts = useQuery({
    queryKey: ['pharmacy', 'alerts', days],
    queryFn: () => pharmacyApi.alerts(days),
  });
  if (alerts.isPending) return <Spinner />;
  if (alerts.error) return <ErrorMessage error={alerts.error} />;
  const a = alerts.data;
  const batchRows = (list, status) =>
    list.map((b) => (
      <tr key={b.id}>
        <td className="py-2 pr-3">
          <Link
            to={`/pharmacy/items/${b.item.id}`}
            className="font-semibold text-brand-700 hover:underline"
          >
            {itemLabel(b.item)}
          </Link>
        </td>
        <td className="py-2 pr-3">{b.batchNo}</td>
        <td className="py-2 pr-3">
          <ExpiryBadge status={status} date={b.expiryDate} />
        </td>
        <td className="py-2 pr-3 text-right">
          {b.qtyOnHand} {b.item.unit}
        </td>
      </tr>
    ));
  const batchTable = (list, status, empty) =>
    list.length === 0 ? (
      <p className="text-sm text-ink-500">{empty}</p>
    ) : (
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="text-xs uppercase text-ink-500">
          <tr>
            <th className="py-2 pr-3">Medicine</th>
            <th className="py-2 pr-3">Batch</th>
            <th className="py-2 pr-3">Expiry</th>
            <th className="py-2 pr-3 text-right">On hand</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">{batchRows(list, status)}</tbody>
      </table>
    );
  return (
    <div className="space-y-6">
      <Card title={`Low stock (${a.lowStock.length})`}>
        {a.lowStock.length === 0 ? (
          <p className="text-sm text-ink-500">Every medicine is above its reorder level.</p>
        ) : (
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Medicine</th>
                <th className="py-2 pr-3">Stock</th>
                <th className="py-2 pr-3 text-right">Usable stock</th>
                <th className="py-2 pr-3 text-right">Reorder level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {a.lowStock.map((i) => (
                <tr key={i.id}>
                  <td className="py-2 pr-3">
                    <Link
                      to={`/pharmacy/items/${i.id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      {itemLabel(i)}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">
                    <StockBadge level={i.stockLevel} />
                  </td>
                  <td className="py-2 pr-3 text-right">
                    {i.usableQty} {i.unit}
                  </td>
                  <td className="py-2 pr-3 text-right">{i.reorderLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card
        title={`Expiring within ${a.days} days (${a.expiring.length})`}
        actions={
          <Select
            aria-label="Expiry window"
            className="w-36"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="30">30 days</option>
            <option value="60">60 days</option>
            <option value="90">90 days</option>
            <option value="180">180 days</option>
          </Select>
        }
      >
        {batchTable(a.expiring, 'expiring', 'No batch expires in this window.')}
      </Card>
      <Card title={`Expired, still on the shelf (${a.expired.length})`}>
        {a.expired.length > 0 && (
          <p className="mb-3 text-xs text-ink-500">
            Expired batches are never dispensed. Open the medicine to write them off.
          </p>
        )}
        {batchTable(a.expired, 'expired', 'No expired stock on the shelf.')}
      </Card>
    </div>
  );
}
