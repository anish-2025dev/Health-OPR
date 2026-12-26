import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui';
import { apiDownload } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { itemLabel } from '@/features/pharmacy/pharmacy-api';
import { NoteBadge } from './ConsultationsPage';
import {
  CLINICAL_SAFETY_HINT,
  ITEM_FIELDS,
  SECTIONS,
  clinicalApi,
  itemSummary,
  newRequestKey,
  useClinicalAccess,
  useRefreshClinical,
} from './clinical-api';

const textareaClass =
  'block w-full rounded-xl border border-field bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-[3px] focus:ring-reward';

const VISIT = { opd: 'Outpatient visit', ipd: 'Inpatient stay', emergency: 'Emergency visit' };

/** One consultation note: the author's draft editor, or the signed note with its addenda. */
export function ConsultationNotePage() {
  const { id } = useParams();
  const { auth, canWrite } = useClinicalAccess();
  const note = useQuery({
    queryKey: ['clinical', 'note', id],
    queryFn: () => clinicalApi.note(id),
  });
  if (note.isPending) return <Spinner />;
  if (note.error) return <ErrorMessage error={note.error} />;
  const n = note.data;
  const editable = n.isMine && n.status === 'draft' && canWrite;
  const labLink = `/lab?${new URLSearchParams({
    tab: 'order',
    patientId: n.patient.id,
    encounterId: n.encounter.id,
    branchId: n.branch.id,
  })}`;
  return (
    <>
      <PageHeader
        title={n.patient.fullName}
        description={`${n.patient.patientNumber} · ${VISIT[n.encounter.visitType] ?? 'Visit'} · ${
          n.doctor.displayName
        } · ${n.branch.name}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NoteBadge status={n.status} />
            <Link
              to={`/patients/${n.patient.id}/timeline`}
              className="text-sm font-medium text-brand-700 underline"
            >
              Patient history
            </Link>
            {auth.can('lab.order') && (
              <Link to={labLink} className="text-sm font-medium text-brand-700 underline">
                Order lab tests
              </Link>
            )}
          </div>
        }
      />
      <p className="mb-4 text-xs text-ink-500">{CLINICAL_SAFETY_HINT}</p>
      {editable ? (
        <NoteEditor key={`${n.id}:${n.updatedAt}`} note={n} />
      ) : (
        <SignedNote note={n} canAddendum={n.isMine && n.status === 'signed' && canWrite} />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------- editor
const emptyItem = () => ({
  medicineName: '',
  inventoryItemId: '',
  dose: '',
  frequency: '',
  duration: '',
  route: '',
  instructions: '',
  quantity: '',
});

const itemFromApi = (i) => ({
  medicineName: i.medicineName,
  inventoryItemId: i.inventoryItem?.id ?? '',
  ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.field, i[f.field] ?? ''])),
  quantity: i.quantity ? String(i.quantity) : '',
});

const itemBody = (i) => ({
  medicineName: i.medicineName.trim(),
  inventoryItemId: i.inventoryItemId || null,
  ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.field, i[f.field].trim() || null])),
  quantity: /^\d{1,6}$/.test(i.quantity.trim()) ? Number(i.quantity) : null,
});

const LEAVE_MESSAGE = 'You have unsaved changes. Leave anyway?';

/**
 * While the note has unsaved changes, ask before the page is closed or reloaded and before an
 * in-app link is followed (the app uses BrowserRouter, which has no navigation blocker). The
 * browser's own Back button is not covered. Owner decision 2026-12-14: warn before leaving.
 */
function useUnsavedWarning(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e) => {
      const link = e.target.closest?.('a[href]');
      if (!link || link.target === '_blank' || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!window.confirm(LEAVE_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}

function NoteEditor({ note }) {
  const { auth, canSign } = useClinicalAccess();
  const qc = useQueryClient();
  const refresh = useRefreshClinical();
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(SECTIONS.map((s) => [s.field, note.sections[s.field] ?? ''])),
    icd10Code: note.icd10Code ?? '',
    followUpDate: note.followUpDate ?? '',
    rxNotes: note.prescription?.notes ?? '',
  }));
  const [items, setItems] = useState(() => note.prescription?.items.map(itemFromApi) ?? []);
  // A save replaces the note in the cache, which remounts this editor with dirty = false.
  const [dirty, setDirty] = useState(false);
  useUnsavedWarning(dirty);
  const stock = useQuery({
    queryKey: ['clinical', 'pharmacy-items'],
    queryFn: clinicalApi.pharmacyItems,
    enabled: auth.can('pharmacy.read'),
  });
  const medicines = (stock.data?.data ?? []).filter(
    (i) => i.active && i.branch.id === note.branch.id,
  );
  const set = (field) => (e) => {
    setDirty(true);
    setForm((f) => ({ ...f, [field]: e.target.value }));
  };
  const setItem = (index, field, value) => {
    setDirty(true);
    setItems((list) => list.map((it, i) => (i === index ? { ...it, [field]: value } : it)));
  };
  const body = () => ({
    ...Object.fromEntries(SECTIONS.map((s) => [s.field, form[s.field]])),
    icd10Code: form.icd10Code,
    followUpDate: form.followUpDate || null,
    prescription: {
      notes: form.rxNotes,
      items: items.filter((i) => i.medicineName.trim()).map(itemBody),
    },
  });
  const afterSave = (data) => {
    qc.setQueryData(['clinical', 'note', note.id], data);
    refresh();
  };
  const save = useMutation({
    mutationFn: () => clinicalApi.save(note.id, body()),
    onSuccess: (data) => {
      setDirty(false);
      afterSave(data);
    },
  });
  const sign = useMutation({
    mutationFn: async () => {
      await clinicalApi.save(note.id, body());
      return clinicalApi.sign(note.id);
    },
    onSuccess: afterSave,
  });
  return (
    <form
      className="grid gap-6 lg:grid-cols-[1.3fr_1fr]"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Card title="Consultation note (draft)">
        <div className="space-y-3">
          {SECTIONS.map((s) => (
            <Field key={s.field} label={s.label} htmlFor={`note-${s.field}`}>
              <textarea
                id={`note-${s.field}`}
                rows={s.rows}
                maxLength={s.max}
                className={textareaClass}
                value={form[s.field]}
                onChange={set(s.field)}
              />
            </Field>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="ICD-10 code (optional)"
              htmlFor="note-icd10"
              hint="Typed by you, e.g. J06.9; no code list is checked."
            >
              <Input
                id="note-icd10"
                maxLength={8}
                value={form.icd10Code}
                onChange={set('icd10Code')}
              />
            </Field>
            <Field label="Follow-up date (optional)" htmlFor="note-follow-up">
              <Input
                id="note-follow-up"
                type="date"
                value={form.followUpDate}
                onChange={set('followUpDate')}
              />
            </Field>
          </div>
        </div>
      </Card>
      <div className="space-y-6">
        <Card
          title="Prescription"
          actions={
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => {
                setDirty(true);
                setItems((list) => [...list, emptyItem()]);
              }}
            >
              Add medicine
            </Button>
          }
        >
          {items.length === 0 && <p className="text-sm text-ink-500">No medicines prescribed.</p>}
          <ol className="space-y-4">
            {items.map((it, index) => (
              <li key={index} className="space-y-2 rounded-xl border border-outline p-3">
                <Field label={`Medicine ${index + 1}`} htmlFor={`rx-${index}-name`}>
                  <Input
                    id={`rx-${index}-name`}
                    maxLength={160}
                    value={it.medicineName}
                    onChange={(e) => setItem(index, 'medicineName', e.target.value)}
                  />
                </Field>
                {medicines.length > 0 && (
                  <Field label="Pharmacy item (optional)" htmlFor={`rx-${index}-item`}>
                    <Select
                      id={`rx-${index}-item`}
                      value={it.inventoryItemId}
                      onChange={(e) => {
                        const chosen = medicines.find((m) => m.id === e.target.value);
                        setItem(index, 'inventoryItemId', e.target.value);
                        if (chosen && !it.medicineName.trim())
                          setItem(index, 'medicineName', itemLabel(chosen));
                      }}
                    >
                      <option value="">Not linked</option>
                      {medicines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {itemLabel(m)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  {ITEM_FIELDS.map((f) => (
                    <Field key={f.field} label={f.label} htmlFor={`rx-${index}-${f.field}`}>
                      <Input
                        id={`rx-${index}-${f.field}`}
                        maxLength={f.max}
                        value={it[f.field]}
                        onChange={(e) => setItem(index, f.field, e.target.value)}
                      />
                    </Field>
                  ))}
                  <Field label="Quantity" htmlFor={`rx-${index}-qty`}>
                    <Input
                      id={`rx-${index}-qty`}
                      inputMode="numeric"
                      value={it.quantity}
                      onChange={(e) => setItem(index, 'quantity', e.target.value)}
                    />
                  </Field>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    setDirty(true);
                    setItems((list) => list.filter((_, i) => i !== index));
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ol>
          <div className="mt-3">
            <Field label="Advice for the patient (optional)" htmlFor="rx-notes">
              <textarea
                id="rx-notes"
                rows={2}
                maxLength={1000}
                className={textareaClass}
                value={form.rxNotes}
                onChange={set('rxNotes')}
              />
            </Field>
          </div>
        </Card>
        <Card title="Save and sign">
          <p role="status" className="mb-2 text-sm text-ink-600">
            {dirty ? 'Unsaved changes.' : `Draft saved at ${formatDateTime(note.updatedAt)}.`}
          </p>
          <ErrorMessage error={save.error || sign.error} />
          <p className="mb-3 text-sm text-ink-600">
            Only you see this draft. Once signed, the note and prescription cannot be changed;
            corrections are added as addenda.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" disabled={save.isPending || sign.isPending}>
              Save draft
            </Button>
            {canSign && (
              <Button
                type="button"
                disabled={save.isPending || sign.isPending}
                onClick={() =>
                  window.confirm('Sign this note? It cannot be changed after signing.') &&
                  sign.mutate()
                }
              >
                Sign note
              </Button>
            )}
          </div>
        </Card>
      </div>
    </form>
  );
}

// ----------------------------------------------------------------------------- signed view
function SignedNote({ note, canAddendum }) {
  const n = note;
  const [pdfError, setPdfError] = useState(null);
  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <Card
        title={
          n.status === 'signed' ? `Signed ${formatDateTime(n.signedAt)}` : 'Draft (not signed)'
        }
      >
        <dl className="space-y-3 text-sm">
          {SECTIONS.map((s) => (
            <div key={s.field}>
              <dt className="text-xs font-semibold uppercase text-ink-500">{s.label}</dt>
              <dd className="whitespace-pre-wrap">{n.sections[s.field] || '—'}</dd>
            </div>
          ))}
          <div className="flex flex-wrap gap-6">
            <div>
              <dt className="text-xs font-semibold uppercase text-ink-500">ICD-10</dt>
              <dd>{n.icd10Code ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-ink-500">Follow-up</dt>
              <dd>{n.followUpDate ?? '—'}</dd>
            </div>
          </div>
        </dl>
      </Card>
      <div className="space-y-6">
        <Card
          title="Prescription"
          actions={
            n.status === 'signed' && n.prescription ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPdfError(null);
                  apiDownload(
                    `/clinical/prescriptions/${n.prescription.id}/pdf`,
                    `prescription-${n.patient.patientNumber}.pdf`,
                  ).catch(setPdfError);
                }}
              >
                Download PDF
              </Button>
            ) : null
          }
        >
          <ErrorMessage error={pdfError} />
          {!n.prescription || n.prescription.items.length === 0 ? (
            <p className="text-sm text-ink-500">No medicines prescribed.</p>
          ) : (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {n.prescription.items.map((i) => (
                <li key={i.id}>
                  <span className="font-medium">{itemSummary(i)}</span>
                  {i.instructions && <span className="block text-ink-600">{i.instructions}</span>}
                  {i.quantity && (
                    <span className="block text-xs text-ink-500">Qty {i.quantity}</span>
                  )}
                  {i.dispensed.count > 0 && (
                    <span className="block text-xs text-success-700">
                      Dispensed {i.dispensed.quantity}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
          {n.prescription?.notes && (
            <p className="mt-3 text-sm text-ink-600">{n.prescription.notes}</p>
          )}
        </Card>
        <Addenda note={n} canAddendum={canAddendum} />
      </div>
    </div>
  );
}

function Addenda({ note, canAddendum }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const add = useMutation({
    mutationFn: () => clinicalApi.addendum(note.id, text.trim(), requestKey),
    onSuccess: () => {
      setText('');
      setRequestKey(newRequestKey());
      qc.invalidateQueries({ queryKey: ['clinical'] });
    },
  });
  return (
    <Card title="Addenda">
      {note.addenda.length === 0 && <p className="text-sm text-ink-500">No addenda.</p>}
      <ul className="space-y-3">
        {note.addenda.map((a) => (
          <li key={a.id} className="text-sm">
            <span className="whitespace-pre-wrap">{a.text}</span>
            <span className="block text-xs text-ink-500">
              {a.author} · {formatDateTime(a.createdAt)}
            </span>
          </li>
        ))}
      </ul>
      {canAddendum && (
        <form
          className="mt-4 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <ErrorMessage error={add.error} />
          <Field label="Add an addendum" htmlFor="addendum-text">
            <textarea
              id="addendum-text"
              rows={3}
              maxLength={4000}
              className={textareaClass}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Button type="submit" size="sm" disabled={text.trim().length < 3 || add.isPending}>
            Add addendum
          </Button>
        </form>
      )}
    </Card>
  );
}
