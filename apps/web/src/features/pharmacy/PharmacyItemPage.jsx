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
import { MOVEMENT_TYPE, itemLabel, newRequestKey, pharmacyApi } from './pharmacy-api';
import { ExpiryBadge, ReceiveForm, StockBadge } from './PharmacyPage';
import { normalizePrice, usePharmacyAccess, useRefreshPharmacy } from './pharmacy-hooks';

/** One medicine: its batches by expiry, stock actions and the stock ledger. */
export function PharmacyItemPage() {
  const { id } = useParams();
  const { canManage } = usePharmacyAccess();
  const item = useQuery({
    queryKey: ['pharmacy', 'item', id],
    queryFn: () => pharmacyApi.item(id),
  });
  if (item.isPending) return <Spinner />;
  if (item.error) return <ErrorMessage error={item.error} />;
  const i = item.data;
  return (
    <>
      <PageHeader
        title={itemLabel(i)}
        description={[
          i.genericName,
          i.form,
          `${inrRupees(i.salePrice)} per ${i.unit}`,
          i.branch.name,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {i.active ? <StockBadge level={i.stockLevel} /> : <Badge>Switched off</Badge>}
            {i.expiringSoon && <ExpiryBadge status="expiring" date={i.nextExpiry} />}
            <Link
              to="/pharmacy"
              className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 hover:underline"
            >
              All medicines
            </Link>
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-6">
          <BatchesCard item={i} canManage={canManage} />
          <LedgerCard itemId={i.id} />
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Stock">
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-ink-500">Usable stock</dt>
              <dd className="font-semibold">
                {i.usableQty} {i.unit}
              </dd>
              <dt className="text-ink-500">Expired on shelf</dt>
              <dd>{i.expiredQty}</dd>
              <dt className="text-ink-500">Reorder level</dt>
              <dd>{i.reorderLevel}</dd>
              <dt className="text-ink-500">Next expiry</dt>
              <dd>{i.nextExpiry ?? '—'}</dd>
            </dl>
          </Card>
          {canManage && i.active && <ReceiveForm itemId={i.id} />}
          {canManage && <EditItemCard item={i} />}
        </div>
      </div>
    </>
  );
}

function BatchesCard({ item, canManage }) {
  const [adjusting, setAdjusting] = useState(null);
  const refresh = useRefreshPharmacy();
  const expire = useMutation({
    mutationFn: (batchId) => pharmacyApi.expire(batchId, {}, newRequestKey()),
    onSuccess: refresh,
  });
  return (
    <Card title="Batches (first to expire first)">
      <ErrorMessage error={expire.error} />
      {item.batches.length === 0 && <p className="text-sm text-ink-500">No stock received yet.</p>}
      {item.batches.length > 0 && (
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">Batch</th>
              <th className="py-2 pr-3">Expiry</th>
              <th className="py-2 pr-3 text-right">On hand</th>
              <th className="py-2 pr-3 text-right">Received</th>
              {canManage && <th className="py-2 pr-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {item.batches.map((b) => (
              <tr key={b.id}>
                <td className="py-2 pr-3 font-medium">{b.batchNo}</td>
                <td className="py-2 pr-3">
                  <ExpiryBadge status={b.expiryStatus} date={b.expiryDate} />
                </td>
                <td className="py-2 pr-3 text-right">{b.qtyOnHand}</td>
                <td className="py-2 pr-3 text-right">{b.qtyReceived}</td>
                {canManage && (
                  <td className="py-2 pr-3 text-right">
                    <span className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Adjust batch ${b.batchNo}`}
                        onClick={() => setAdjusting(b)}
                      >
                        Adjust
                      </Button>
                      {b.expiryStatus === 'expired' && b.qtyOnHand > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Write off batch ${b.batchNo}`}
                          disabled={expire.isPending}
                          onClick={() => expire.mutate(b.id)}
                        >
                          Write off
                        </Button>
                      )}
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adjusting && (
        <AdjustForm key={adjusting.id} batch={adjusting} onClose={() => setAdjusting(null)} />
      )}
    </Card>
  );
}

function AdjustForm({ batch, onClose }) {
  const refresh = useRefreshPharmacy();
  const [change, setChange] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState(null);
  const [requestKey] = useState(newRequestKey);
  const save = useMutation({
    mutationFn: (body) => pharmacyApi.adjust(batch.id, body, requestKey),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  return (
    <form
      className="mt-4 grid gap-3 rounded-xl border border-outline p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^-?\d{1,6}$/.test(change.trim()) || Number(change) === 0) {
          return setProblem('Enter a whole number: negative to remove, positive to add');
        }
        setProblem(null);
        save.mutate({ change: Number(change), reason: reason.trim() });
      }}
    >
      <p className="text-sm font-semibold sm:col-span-2">
        Adjust batch {batch.batchNo} ({batch.qtyOnHand} on hand)
      </p>
      {problem && (
        <div className="sm:col-span-2">
          <Alert>{problem}</Alert>
        </div>
      )}
      <div className="sm:col-span-2">
        <ErrorMessage error={save.error} />
      </div>
      <Field
        label="Change (units)"
        htmlFor="adjust-change"
        hint="For example -2 for broken strips."
      >
        <Input
          id="adjust-change"
          required
          value={change}
          onChange={(e) => setChange(e.target.value)}
        />
      </Field>
      <Field label="Reason" htmlFor="adjust-reason">
        <Input
          id="adjust-reason"
          required
          minLength={3}
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          Save adjustment
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function LedgerCard({ itemId }) {
  const ledger = useQuery({
    queryKey: ['pharmacy', 'movements', itemId],
    queryFn: () => pharmacyApi.movements(itemId),
  });
  return (
    <Card title="Stock ledger">
      {ledger.isPending && <Spinner />}
      <ErrorMessage error={ledger.error} />
      {ledger.data?.data.length === 0 && <p className="text-sm text-ink-500">No movements yet.</p>}
      {ledger.data?.data.length > 0 && (
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">When</th>
              <th className="py-2 pr-3">Movement</th>
              <th className="py-2 pr-3">Batch</th>
              <th className="py-2 pr-3 text-right">Change</th>
              <th className="py-2 pr-3 text-right">After</th>
              <th className="py-2 pr-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {ledger.data.data.map((m) => (
              <tr key={m.id}>
                <td className="py-2 pr-3">{formatDateTime(m.createdAt)}</td>
                <td className="py-2 pr-3">{MOVEMENT_TYPE[m.type] ?? m.type}</td>
                <td className="py-2 pr-3">{m.batch.batchNo}</td>
                <td className="py-2 pr-3 text-right">
                  {m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}
                </td>
                <td className="py-2 pr-3 text-right">{m.qtyAfter}</td>
                <td className="py-2 pr-3">
                  {m.patient && (
                    <span className="block">
                      {m.patient.fullName} · {m.patient.patientNumber}
                      {m.billNumber && ` · ${m.billNumber}`}
                    </span>
                  )}
                  {m.reason && <span className="block text-ink-600">{m.reason}</span>}
                  {m.actor && <span className="block text-xs text-ink-500">by {m.actor}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function EditItemCard({ item }) {
  const refresh = useRefreshPharmacy();
  const [price, setPrice] = useState(item.salePrice);
  const [reorder, setReorder] = useState(String(item.reorderLevel));
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: (body) => pharmacyApi.updateItem(item.id, body),
    onSuccess: refresh,
  });
  return (
    <Card title="Price and reorder level">
      {problem && <Alert>{problem}</Alert>}
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const salePrice = normalizePrice(price);
          if (salePrice === null) return setProblem('Enter the price in rupees, e.g. 2.50');
          if (!/^\d{1,6}$/.test(reorder.trim())) {
            return setProblem('The reorder level is a whole number');
          }
          setProblem(null);
          save.mutate({ salePrice, reorderLevel: Number(reorder) });
        }}
      >
        <Field
          label="Price per unit (₹)"
          htmlFor="edit-price"
          hint="Applies to later dispenses only."
        >
          <Input
            id="edit-price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        <Field label="Reorder level" htmlFor="edit-reorder">
          <Input
            id="edit-reorder"
            inputMode="numeric"
            value={reorder}
            onChange={(e) => setReorder(e.target.value)}
          />
        </Field>
        <span className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => save.mutate({ active: !item.active })}
          >
            {item.active ? 'Switch off' : 'Switch on'}
          </Button>
        </span>
      </form>
    </Card>
  );
}
