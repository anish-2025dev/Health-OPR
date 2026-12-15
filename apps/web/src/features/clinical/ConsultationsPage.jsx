import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, ErrorMessage, PageHeader, Spinner } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useShowMore } from '@/lib/use-show-more';
import { ShowMoreButton } from '@/components/ShowMore';
import { QUEUE_STATUS, timeOf } from '@/features/clinic/format';
import { CLINICAL_SAFETY_HINT, NOTE_STATUS, clinicalApi, useClinicalAccess } from './clinical-api';

export const NoteBadge = ({ status }) =>
  NOTE_STATUS[status] ? (
    <Badge tone={NOTE_STATUS[status].tone}>{NOTE_STATUS[status].label}</Badge>
  ) : null;

/** The action for one visit: continue a draft, view a signed note or start a consultation. */
function ConsultationAction({ consultation, onStart, busy }) {
  if (consultation?.status === 'draft') {
    return (
      <Link
        to={`/consultations/notes/${consultation.noteId}`}
        className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-on-primary"
      >
        Continue consultation
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {consultation?.status === 'signed' && (
        <Link
          to={`/consultations/notes/${consultation.noteId}`}
          className="text-sm font-medium text-brand-700 underline"
        >
          View note
        </Link>
      )}
      <Button size="sm" onClick={onStart} disabled={busy}>
        {consultation ? 'New note' : 'Start consultation'}
      </Button>
    </div>
  );
}

/**
 * A doctor's consultations (HMS P7): today's queue tokens and their admitted patients, each with
 * "start / continue consultation", and their recent notes.
 */
function NoteList({ notes }) {
  if (notes.length === 0) return null;
  return (
    <ul className="divide-y divide-ink-100">
      {notes.map((n) => (
        <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="text-sm">
            <Link to={`/consultations/notes/${n.id}`} className="font-medium text-brand-700">
              {n.patient.fullName}
            </Link>{' '}
            <span className="text-ink-500">
              {n.chiefComplaint ?? 'No complaint written'} ·{' '}
              {formatDateTime(n.signedAt ?? n.updatedAt)}
            </span>
          </span>
          <NoteBadge status={n.status} />
        </li>
      ))}
    </ul>
  );
}

export function ConsultationsPage() {
  const { canWrite } = useClinicalAccess();
  const navigate = useNavigate();
  const [date, setDate] = useState('');
  const work = useQuery({
    queryKey: ['clinical', 'worklist', date],
    queryFn: () => clinicalApi.worklist({ date: date || undefined }),
  });
  const mine = useQuery({
    queryKey: ['clinical', 'notes', 'mine'],
    queryFn: () => clinicalApi.notes({ mine: 'true', limit: 20 }),
  });
  // Unsigned notes first: a draft sat in a 20-row list and was easy to miss (review 2026-12-15).
  const drafts = useQuery({
    queryKey: ['clinical', 'notes', 'mine', 'draft'],
    queryFn: () => clinicalApi.notes({ mine: 'true', status: 'draft', limit: 50 }),
  });
  const unsigned = (drafts.data?.data ?? []).filter((n) => n.status === 'draft');
  const recent = useShowMore(mine.data?.data, 5);
  const start = useMutation({
    mutationFn: clinicalApi.start,
    onSuccess: (note) => navigate(`/consultations/notes/${note.id}`),
  });

  const w = work.data;
  return (
    <>
      <PageHeader
        title="Consultations"
        description="Your patients for the day. Start or continue a consultation note; sign it when it is complete."
      />
      <p className="mb-4 text-xs text-ink-500">{CLINICAL_SAFETY_HINT}</p>
      {work.isPending && <Spinner />}
      <ErrorMessage error={work.error || start.error} />
      {w && !w.doctor && (
        <Alert tone="amber">
          Your login is not linked to a doctor profile. Ask a clinic manager to link it under
          Doctors.
        </Alert>
      )}
      {w?.doctor && (
        <div className="grid gap-6">
          {unsigned.length > 0 && (
            <Card title={`Unsigned notes (${unsigned.length})`}>
              <p className="mb-2 text-sm text-ink-600">
                Finish and sign these; an unsigned note is not part of the record yet.
              </p>
              <NoteList notes={unsigned} />
            </Card>
          )}
          <Card
            title={`Queue · ${w.doctor.displayName}`}
            actions={
              <label className="flex items-center gap-2 text-sm">
                Day
                <input
                  type="date"
                  aria-label="Day"
                  className="rounded-lg border border-outline bg-surface px-2 py-1 text-sm"
                  value={date || w.date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            }
          >
            {w.queue.length === 0 ? (
              <p className="text-sm text-ink-500">No patients in your queue for this day.</p>
            ) : (
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase text-ink-500">
                  <tr>
                    <th className="py-2 pr-3">Token</th>
                    <th className="py-2 pr-3">Patient</th>
                    <th className="py-2 pr-3">Queue</th>
                    <th className="py-2 pr-3">Note</th>
                    <th className="py-2">Consultation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {w.queue.map((q) => {
                    const [label, tone] = QUEUE_STATUS[q.status] ?? [q.status, 'slate'];
                    return (
                      <tr key={q.queueEntryId}>
                        <td className="py-2 pr-3 text-lg font-semibold">{q.token}</td>
                        <td className="py-2 pr-3">
                          <Link
                            to={`/patients/${q.patient.id}/timeline`}
                            className="font-medium text-brand-700"
                          >
                            {q.patient.fullName}
                          </Link>
                          <span className="block text-xs text-ink-500">
                            {q.patient.patientNumber} ·{' '}
                            {q.kind === 'walk_in'
                              ? 'Walk-in'
                              : `Appointment${q.slotStart ? ` ${timeOf(q.slotStart)}` : ''}`}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          <Badge tone={tone}>{label}</Badge>
                        </td>
                        <td className="py-2 pr-3">
                          {q.consultation ? <NoteBadge status={q.consultation.status} /> : '—'}
                        </td>
                        <td className="py-2">
                          {canWrite && q.status !== 'cancelled' && (
                            <ConsultationAction
                              consultation={q.consultation}
                              busy={start.isPending}
                              onStart={() => start.mutate({ queueEntryId: q.queueEntryId })}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="My admitted patients">
            {w.inpatients.length === 0 ? (
              <p className="text-sm text-ink-500">No admitted patients under your care.</p>
            ) : (
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase text-ink-500">
                  <tr>
                    <th className="py-2 pr-3">Patient</th>
                    <th className="py-2 pr-3">Ward / bed</th>
                    <th className="py-2 pr-3">Note</th>
                    <th className="py-2">Consultation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {w.inpatients.map((a) => (
                    <tr key={a.admissionId}>
                      <td className="py-2 pr-3">
                        <Link
                          to={`/patients/${a.patient.id}/timeline`}
                          className="font-medium text-brand-700"
                        >
                          {a.patient.fullName}
                        </Link>
                        <span className="block text-xs text-ink-500">
                          Admitted {formatDateTime(a.admittedAt)}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {a.ward} · {a.bedCode}
                      </td>
                      <td className="py-2 pr-3">
                        {a.consultation ? <NoteBadge status={a.consultation.status} /> : '—'}
                      </td>
                      <td className="py-2">
                        {canWrite && (
                          <ConsultationAction
                            consultation={a.consultation}
                            busy={start.isPending}
                            onStart={() => start.mutate({ admissionId: a.admissionId })}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="My recent notes">
            {mine.isPending && <Spinner />}
            <ErrorMessage error={mine.error} />
            {mine.data?.data.length === 0 && (
              <p className="text-sm text-ink-500">You have not written any notes yet.</p>
            )}
            <NoteList notes={recent.shown} />
            <ShowMoreButton hidden={recent.hidden} onClick={recent.more} />
          </Card>
        </div>
      )}
    </>
  );
}
