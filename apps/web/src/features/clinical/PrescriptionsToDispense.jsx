import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorMessage, Input, Select, Spinner } from '@/components/ui';
import { Toast } from '@/components/overlays';
import { formatDateTime } from '@/lib/format';
import { itemLabel, newRequestKey, pharmacyApi } from '@/features/pharmacy/pharmacy-api';
import { clinicalApi, itemSummary } from './clinical-api';

/**
 * Pharmacy: signed prescriptions with lines nothing was dispensed against yet (HMS P7). Medicines
 * and the doctor's instructions only, never the consultation note. The pharmacist chooses the
 * stock item and quantity and dispenses through the pharmacy API (FEFO, billed).
 */
export function PrescriptionsToDispense({ canDispense, onDispensed }) {
  const [status, setStatus] = useState('pending');
  // A toast, not a message in the line: a dispensed prescription leaves the "waiting" list at once.
  const [toast, setToast] = useState('');
  const list = useQuery({
    queryKey: ['clinical', 'prescriptions', status],
    queryFn: () => clinicalApi.prescriptions({ status }),
  });
  const items = useQuery({
    queryKey: ['pharmacy', 'items', 'all', ''],
    queryFn: () => pharmacyApi.items({ status: 'all' }),
    enabled: canDispense,
  });
  const stocked = (items.data?.data ?? []).filter((i) => i.active && i.usableQty > 0);
  return (
    <>
      <Card
        title="Prescriptions to dispense"
        actions={
          <Select
            aria-label="Show"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-auto"
          >
            <option value="pending">Waiting to dispense</option>
            <option value="all">All signed prescriptions</option>
          </Select>
        }
      >
        {list.isPending && <Spinner />}
        <ErrorMessage error={list.error} />
        {list.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">No prescriptions waiting.</p>
        )}
        <ul className="space-y-4">
          {list.data?.data.map((rx) => (
            <li key={rx.id} className="rounded-xl border border-outline p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  {rx.patient.fullName}{' '}
                  <span className="text-xs text-ink-500">{rx.patient.patientNumber}</span>
                </span>
                <span className="text-xs text-ink-500">
                  {rx.doctor} · {rx.branch.name} · signed {formatDateTime(rx.signedAt)}
                </span>
              </div>
              {rx.notes && <p className="mt-1 text-sm text-ink-600">{rx.notes}</p>}
              <ul className="mt-2 divide-y divide-ink-100">
                {rx.items.map((line) => (
                  <PrescriptionLine
                    key={line.id}
                    rx={rx}
                    line={line}
                    stocked={stocked.filter((s) => s.branch.id === rx.branch.id)}
                    canDispense={canDispense}
                    onDispensed={(message) => {
                      setToast(message);
                      onDispensed?.();
                    }}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Card>
      <Toast message={toast} onClose={() => setToast('')} />
    </>
  );
}

function PrescriptionLine({ rx, line, stocked, canDispense, onDispensed }) {
  // What the doctor prescribed and is not yet given; null when no quantity was prescribed.
  const left = line.quantity ? Math.max(line.quantity - line.dispensed.quantity, 0) : null;
  // Owner decision 2026-12-14: a fully dispensed line offers no Dispense.
  const full = left === 0;
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState(line.inventoryItem?.id ?? '');
  const [quantity, setQuantity] = useState(left ? String(left) : '1');
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const dispense = useMutation({
    mutationFn: (body) => pharmacyApi.dispense(body, requestKey),
    onSuccess: (result) => {
      setOpen(false);
      setRequestKey(newRequestKey());
      onDispensed(
        `Dispensed ${result.quantity} ${result.item.unit} of ${itemLabel(result.item)} to ${rx.patient.fullName}; added to bill ${result.bill.billNumber}.`,
      );
    },
  });
  const qty = /^\d{1,6}$/.test(quantity.trim()) ? Number(quantity) : null;
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">{itemSummary(line)}</span>
          {line.instructions && <span className="block text-ink-600">{line.instructions}</span>}
          {line.quantity && <span className="block text-xs text-ink-500">Qty {line.quantity}</span>}
        </span>
        {line.pending ? (
          <Badge tone="amber">Not dispensed</Badge>
        ) : full ? (
          <Badge tone="green">Fully dispensed ({line.dispensed.quantity})</Badge>
        ) : left ? (
          <Badge tone="amber">
            Dispensed {line.dispensed.quantity} of {line.quantity}
          </Badge>
        ) : (
          <Badge tone="green">Dispensed {line.dispensed.quantity}</Badge>
        )}
      </div>
      {canDispense && !full && !open && (
        <Button size="sm" variant="secondary" className="mt-1" onClick={() => setOpen(true)}>
          Dispense
        </Button>
      )}
      {canDispense && open && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            dispense.mutate({
              patientId: rx.patient.id,
              itemId,
              quantity: qty,
              prescriptionItemId: line.id,
            });
          }}
        >
          <label className="text-xs">
            Stock item
            <Select
              aria-label={`Stock item for ${line.medicineName}`}
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            >
              <option value="">Choose</option>
              {stocked.map((i) => (
                <option key={i.id} value={i.id}>
                  {itemLabel(i)} · {i.usableQty} {i.unit}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs">
            Quantity
            <Input
              aria-label={`Quantity for ${line.medicineName}`}
              inputMode="numeric"
              className="w-24"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <Button size="sm" type="submit" disabled={!itemId || !qty || dispense.isPending}>
            Confirm dispense
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <div className="w-full">
            <ErrorMessage error={dispense.error} />
          </div>
        </form>
      )}
    </li>
  );
}
