import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorMessage, Field, Input, Select, Spinner } from '@/components/ui';
import { Toast } from '@/components/overlays';
import { platformFetch } from './platform-api';
import { formatDateTime } from '@/lib/format';

const STATUS_LABEL = {
  none: 'Not purchased (hidden)',
  trial: 'Trial',
  active: 'Active',
  grace_period: 'Grace period (view only)',
  suspended: 'Suspended (view only)',
  cancelled: 'Not used / cancelled (hidden)',
  expired: 'Expired (view only)',
  scheduled: 'Starts later',
};
/** What the client's users experience in each status (shown under the status choice). */
const STATUS_EFFECT = {
  none: 'The product does not exist for this client: no menus, no dashboard cards, no data.',
  cancelled:
    'Hidden completely, like a product never bought. The data is kept and comes back if it is activated again.',
  suspended: 'Users still see everything but cannot add or change anything.',
  grace_period: 'Users still see everything but cannot add or change anything until it is renewed.',
  trial: 'Full use until the expiry date.',
  active: 'Full use.',
};

const TONE = {
  active: 'green',
  trial: 'brand',
  grace_period: 'amber',
  scheduled: 'amber',
  suspended: 'red',
  expired: 'red',
  cancelled: 'slate',
  none: 'slate',
};

const fmt = (v) => (v ? formatDateTime(v) : '—');
// <input type="datetime-local"> works in local time; the API takes ISO timestamps.
const toInput = (v) =>
  v
    ? new Date(new Date(v).getTime() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : '';
const fromInput = (v) => (v ? new Date(v).toISOString() : undefined);

function EditForm({ orgId, entitlement: e, onDone }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    status: e.status === 'none' ? e.allowedStatuses[0] : e.status,
    startsAt: toInput(e.startsAt) || toInput(new Date().toISOString()),
    expiresAt: toInput(e.expiresAt),
    graceUntil: toInput(e.graceUntil),
    reason: '',
  });
  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });
  const save = useMutation({
    mutationFn: () =>
      platformFetch(`/organizations/${orgId}/subscriptions/${e.product.code}`, {
        method: 'PUT',
        body: {
          status: form.status,
          startsAt: fromInput(form.startsAt),
          expiresAt: fromInput(form.expiresAt),
          graceUntil: form.status === 'grace_period' ? fromInput(form.graceUntil) : undefined,
          reason: form.reason.trim(),
          expectedVersion: e.version,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['platform', 'subs', orgId] });
      onDone(`${e.product.name}: ${STATUS_LABEL[form.status]}. Saved.`);
    },
  });
  const id = (k) => `sub-${e.product.code}-${k}`;
  return (
    <form
      className="mt-3 grid gap-3 rounded-xl bg-sunk p-3 sm:grid-cols-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Status" htmlFor={id('status')}>
        <Select id={id('status')} value={form.status} onChange={set('status')}>
          {e.allowedStatuses.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        {STATUS_EFFECT[form.status] && (
          <p className="mt-1 text-xs text-ink-500">{STATUS_EFFECT[form.status]}</p>
        )}
      </Field>
      <Field label="Starts" htmlFor={id('starts')}>
        <Input
          id={id('starts')}
          type="datetime-local"
          value={form.startsAt}
          onChange={set('startsAt')}
        />
      </Field>
      <Field
        label={form.status === 'trial' ? 'Expires (required for a trial)' : 'Expires (optional)'}
        htmlFor={id('expires')}
      >
        <Input
          id={id('expires')}
          type="datetime-local"
          value={form.expiresAt}
          onChange={set('expiresAt')}
        />
      </Field>
      {form.status === 'grace_period' && (
        <Field
          label="Grace period ends"
          htmlFor={id('grace')}
          hint="No access during grace until a grace policy is defined."
        >
          <Input
            id={id('grace')}
            type="datetime-local"
            value={form.graceUntil}
            onChange={set('graceUntil')}
          />
        </Field>
      )}
      <div className="sm:col-span-2">
        <Field label="Reason (kept in the history)" htmlFor={id('reason')}>
          <Input id={id('reason')} value={form.reason} onChange={set('reason')} maxLength={500} />
        </Field>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <ErrorMessage error={save.error} />
        <div className="flex gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={save.isPending || form.reason.trim().length < 3}
          >
            Save
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDone()}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * Products and subscriptions of one organization (platform admins only). Every change needs a reason
 * and is written to the subscription history and both audit logs; the server enforces the rules.
 */
export function ProductsCard({ orgId }) {
  const [editing, setEditing] = useState(null);
  const [toast, setToast] = useState('');
  const subs = useQuery({
    queryKey: ['platform', 'subs', orgId],
    queryFn: () => platformFetch(`/organizations/${orgId}/subscriptions`),
  });
  return (
    <Card title="Products and subscriptions" className="lg:col-span-2">
      {subs.isPending && <Spinner />}
      <ErrorMessage error={subs.error} />
      {subs.data && (
        <>
          <ul className="divide-y divide-ink-100 text-sm">
            {subs.data.data.map((e) => (
              <li key={e.product.code} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{e.product.name}</span>{' '}
                    <span className="text-xs text-ink-500">{e.product.description}</span>
                    <span className="block text-xs text-ink-500">
                      {e.product.status === 'planned'
                        ? 'Planned product: cannot be assigned yet'
                        : `From ${fmt(e.startsAt)} · until ${e.expiresAt ? fmt(e.expiresAt) : 'no end date'}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={TONE[e.effectiveStatus]}>{STATUS_LABEL[e.effectiveStatus]}</Badge>
                    {e.allowedStatuses.length > 0 && editing !== e.product.code && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditing(e.product.code)}
                      >
                        Change
                      </Button>
                    )}
                  </span>
                </div>
                {editing === e.product.code && (
                  <EditForm
                    orgId={orgId}
                    entitlement={e}
                    onDone={(message) => {
                      setEditing(null);
                      if (message) setToast(message);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          {subs.data.history.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-ink-600">Subscription history</summary>
              <ul className="mt-2 space-y-1 text-xs text-ink-600">
                {subs.data.history.map((h, i) => (
                  <li key={i}>
                    {fmt(h.at)} · {h.product}: {STATUS_LABEL[h.fromStatus ?? 'none']} →{' '}
                    {STATUS_LABEL[h.toStatus]}
                    {h.by ? ` by ${h.by}` : ''} — {h.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <Toast message={toast} onClose={() => setToast('')} />
    </Card>
  );
}
