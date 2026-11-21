import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { Alert, Badge, Button, Card, ErrorMessage, PageHeader, Spinner } from '@/components/ui';

const STATUS = {
  accepted: { label: 'Accepted', tone: 'green' },
  pending: { label: 'Needs your acceptance', tone: 'amber' },
  not_published: { label: 'No agreement yet', tone: 'slate' },
};
const when = (v) => (v ? new Date(v).toLocaleString('en-IN') : '');

function AgreementCard({ row, canAccept }) {
  const qc = useQueryClient();
  const [agreed, setAgreed] = useState(false);
  const accept = useMutation({
    mutationFn: () =>
      apiFetch(`/agreements/${row.agreement.id}/accept`, {
        method: 'POST',
        // The version shown is sent back, so a newer version is never accepted unseen.
        body: { version: row.agreement.version },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agreements'] }),
  });
  const s = STATUS[row.status];
  return (
    <Card title={row.product.name} actions={<Badge tone={s.tone}>{s.label}</Badge>}>
      {!row.agreement ? (
        <p className="text-sm text-slate-500">
          Suntek has not published an agreement for this product.
        </p>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="font-medium">
            {row.agreement.title} · version {row.agreement.version}
          </p>
          {row.status === 'pending' && row.lastAcceptedVersion && (
            <Alert tone="amber">
              The agreement changed since you accepted version {row.lastAcceptedVersion}. Please
              read and accept the new version.
            </Alert>
          )}
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            {row.agreement.body}
          </pre>
          {row.acceptance && (
            <p className="text-xs text-slate-500">
              Accepted by {row.acceptance.acceptedBy} on {when(row.acceptance.acceptedAt)}
            </p>
          )}
          {row.status === 'pending' &&
            (canAccept ? (
              <div className="space-y-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                  />
                  I have read this agreement and accept it for my organization
                </label>
                <ErrorMessage error={accept.error} />
                <Button disabled={!agreed || accept.isPending} onClick={() => accept.mutate()}>
                  Accept
                </Button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Only an organization owner can accept.</p>
            ))}
        </div>
      )}
    </Card>
  );
}

/** Product agreements for the organization (owner decision OD-1). */
export function AgreementsPage() {
  const list = useQuery({ queryKey: ['agreements'], queryFn: () => apiFetch('/agreements') });
  return (
    <>
      <PageHeader
        title="Agreements"
        description="An organization owner must accept each product's agreement, and accept again when Suntek publishes a new version."
      />
      {list.isPending && <Spinner />}
      <ErrorMessage error={list.error} />
      <div className="space-y-6">
        {list.data?.data.map((row) => (
          <AgreementCard key={row.product.code} row={row} canAccept={list.data.canAccept} />
        ))}
      </div>
    </>
  );
}
