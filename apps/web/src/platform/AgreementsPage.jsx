import { useState } from 'react';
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
import { platformFetch } from './platform-api';

const PRODUCTS = [
  ['SUNTEK_MGT', 'Suntek-Mgt (HRMS)'],
  ['SUNTEK_OPS', 'Suntek-ops (hospital)'],
];
const TONE = { draft: 'amber', published: 'green', retired: 'slate' };
const textarea = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono';

function DraftForm({ product, draft, onDone }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ title: draft?.title ?? '', body: draft?.body ?? '' });
  const save = useMutation({
    mutationFn: () =>
      draft
        ? platformFetch(`/agreements/${draft.id}`, { method: 'PATCH', body: form })
        : platformFetch(`/products/${product}/agreements`, { method: 'POST', body: form }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['platform', 'agreements', product] });
      onDone();
    },
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Title" htmlFor="ag-title">
        <Input
          id="ag-title"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          maxLength={200}
        />
      </Field>
      <Field
        label="Agreement text"
        htmlFor="ag-body"
        hint="Paste the text approved by Suntek. Engineering does not write legal terms."
      >
        <textarea
          id="ag-body"
          className={textarea}
          rows={14}
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
        />
      </Field>
      <ErrorMessage error={save.error} />
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={save.isPending || form.title.trim().length < 3 || form.body.trim().length < 20}
        >
          Save draft
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Platform admins write product agreements, publish them, and see every version. */
export function AgreementsPage() {
  const qc = useQueryClient();
  const [product, setProduct] = useState('SUNTEK_MGT');
  const [editing, setEditing] = useState(null);
  const versions = useQuery({
    queryKey: ['platform', 'agreements', product],
    queryFn: () => platformFetch(`/products/${product}/agreements`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['platform', 'agreements', product] });
  const publish = useMutation({
    mutationFn: ({ id, reason }) =>
      platformFetch(`/agreements/${id}/publish`, { method: 'POST', body: { reason } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id) => platformFetch(`/agreements/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });

  return (
    <>
      <PageHeader
        title="Product agreements"
        description="Owners must accept the published agreement of each product. Publishing a new version asks every owner to accept again."
        actions={
          editing !== 'new' && <Button onClick={() => setEditing('new')}>New version</Button>
        }
      />
      <div className="mb-4 max-w-xs">
        <Field label="Product" htmlFor="ag-product">
          <Select
            id="ag-product"
            value={product}
            onChange={(e) => (setProduct(e.target.value), setEditing(null))}
          >
            {PRODUCTS.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="space-y-6">
        {editing === 'new' && (
          <Card title="New draft">
            <DraftForm product={product} onDone={() => setEditing(null)} />
          </Card>
        )}
        {versions.isPending && <Spinner />}
        <ErrorMessage error={versions.error || publish.error || remove.error} />
        {versions.data?.data.length === 0 && (
          <Alert tone="amber">No agreement written for this product yet.</Alert>
        )}
        {versions.data?.data.map((a) => (
          <Card
            key={a.id}
            title={`Version ${a.version} · ${a.title}`}
            actions={<Badge tone={TONE[a.status]}>{a.status}</Badge>}
          >
            {editing === a.id ? (
              <DraftForm product={product} draft={a} onDone={() => setEditing(null)} />
            ) : (
              <>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs">
                  {a.body}
                </pre>
                <p className="mt-2 text-xs text-slate-500">
                  {a.publishedAt
                    ? `Published ${new Date(a.publishedAt).toLocaleString('en-IN')}`
                    : 'Draft'}
                  {a.retiredAt
                    ? ` · replaced ${new Date(a.retiredAt).toLocaleString('en-IN')}`
                    : ''}
                </p>
                {a.status === 'draft' && (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(a.id)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        const reason = window.prompt(
                          'Publish this version? Every owner will have to accept it again. Reason:',
                        );
                        if (reason && reason.trim().length >= 3)
                          publish.mutate({ id: a.id, reason });
                      }}
                    >
                      Publish
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => window.confirm('Delete this draft?') && remove.mutate(a.id)}
                    >
                      Delete draft
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
