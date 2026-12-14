import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, ErrorMessage, Field, Input, Spinner } from '@/components/ui';
import { Toast } from '@/components/overlays';
import { platformFetch } from './platform-api';

/**
 * Modules that a hospital may use only after a review (owner decision D1, 2026-12-07): nursing
 * records and consultation notes with prescriptions. Off for every hospital until Suntek switches
 * them on here, with the review as the reason. While off, the hospital's users have no menus,
 * pages, dashboards or API access for the module.
 */
export function ModulesCard({ orgId }) {
  const qc = useQueryClient();
  const key = ['platform', 'org', orgId, 'modules'];
  const modules = useQuery({
    queryKey: key,
    queryFn: () => platformFetch(`/organizations/${orgId}/modules`),
  });
  const [editing, setEditing] = useState(null);
  const [reason, setReason] = useState('');
  const [toast, setToast] = useState('');
  const save = useMutation({
    mutationFn: ({ code, enabled }) =>
      platformFetch(`/organizations/${orgId}/modules/${code}`, {
        method: 'PUT',
        body: { enabled, reason },
      }),
    onSuccess: (_, { code, enabled }) => {
      const label = modules.data?.data.find((m) => m.code === code)?.label ?? code;
      setToast(`${label}: switched ${enabled ? 'on' : 'off'}.`);
      setEditing(null);
      setReason('');
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ['platform', 'org', orgId] });
    },
  });

  return (
    <Card title="Modules that need a review">
      <p className="text-sm text-ink-700">
        Off until the legal/DPDP review (and clinical sign-off for consultation notes) is done for
        this hospital. Write the review in the reason.
      </p>
      {modules.isPending && <Spinner />}
      {modules.error && <ErrorMessage error={modules.error} />}
      <ul className="mt-3 divide-y divide-ink-100">
        {(modules.data?.data ?? []).map((m) => (
          <li key={m.code} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink-900">{m.label}</span>
              <Badge tone={m.enabled ? 'green' : 'slate'}>{m.enabled ? 'On' : 'Off'}</Badge>
            </div>
            {editing === m.code ? (
              <form
                className="mt-2 space-y-2"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  save.mutate({ code: m.code, enabled: !m.enabled });
                }}
              >
                <Field label="Reason (at least 5 characters)" htmlFor={`reason-${m.code}`}>
                  <Input
                    id={`reason-${m.code}`}
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                    maxLength={500}
                  />
                </Field>
                {save.error && <ErrorMessage error={save.error} />}
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={save.isPending || reason.trim().length < 5}
                  >
                    {m.enabled ? 'Switch off' : 'Switch on'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => (setEditing(null), setReason(''))}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <Button
                className="mt-2"
                size="sm"
                variant="secondary"
                onClick={() => (setEditing(m.code), setReason(''))}
              >
                {m.enabled ? 'Switch off…' : 'Switch on…'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Toast message={toast} onClose={() => setToast('')} />
    </Card>
  );
}
