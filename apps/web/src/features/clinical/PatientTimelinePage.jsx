import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Badge, Card, ErrorMessage, PageHeader, Spinner } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { NoteBadge } from './ConsultationsPage';
import { clinicalApi, itemSummary } from './clinical-api';

const VISIT = { opd: 'Outpatient', ipd: 'Inpatient', emergency: 'Emergency' };
const FLAG_TONE = { high: 'red', low: 'amber', abnormal: 'red', normal: 'green' };

const Empty = ({ children }) => <p className="text-sm text-ink-500">{children}</p>;

/**
 * A patient's history for staff (HMS P7). The server leaves out every section the viewer may not
 * see (notes need clinical.read, results lab.results …); this page shows what it receives.
 */
export function PatientTimelinePage() {
  const { id } = useParams();
  const data = useQuery({
    queryKey: ['clinical', 'timeline', id],
    queryFn: () => clinicalApi.timeline(id),
  });
  if (data.isPending) return <Spinner />;
  if (data.error) return <ErrorMessage error={data.error} />;
  const { patient, sections } = data.data;
  const shown = Object.keys(sections);
  return (
    <>
      <PageHeader
        title={`${patient.fullName} · history`}
        description={`${patient.patientNumber} · visits, notes, prescriptions, tests and admissions you are allowed to see`}
        actions={
          <Link
            to={`/patients/${patient.id}`}
            className="text-sm font-medium text-brand-700 underline"
          >
            Patient record
          </Link>
        }
      />
      {shown.length === 0 && <Empty>Nothing in this history is open to your role.</Empty>}
      <div className="grid gap-6 lg:grid-cols-2">
        {sections.notes && (
          <Card title="Consultation notes">
            {sections.notes.length === 0 && <Empty>No notes.</Empty>}
            <ul className="divide-y divide-ink-100">
              {sections.notes.map((n) => (
                <li key={n.id} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      to={`/consultations/notes/${n.id}`}
                      className="font-medium text-brand-700"
                    >
                      {n.chiefComplaint ?? 'Consultation'}
                    </Link>
                    <NoteBadge status={n.status} />
                  </div>
                  <span className="block text-ink-600">{n.assessment}</span>
                  <span className="block text-xs text-ink-500">
                    {n.doctor.displayName} · {formatDateTime(n.signedAt ?? n.updatedAt)}
                    {n.icd10Code ? ` · ${n.icd10Code}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {sections.prescriptions && (
          <Card title="Prescriptions">
            {sections.prescriptions.length === 0 && <Empty>No signed prescriptions.</Empty>}
            <ul className="divide-y divide-ink-100">
              {sections.prescriptions.map((rx) => (
                <li key={rx.id} className="py-2 text-sm">
                  <span className="text-xs text-ink-500">
                    {rx.doctor} · {formatDateTime(rx.signedAt)}
                  </span>
                  <ul className="list-disc pl-5">
                    {rx.items.map((i) => (
                      <li key={i.id}>
                        {itemSummary(i)}{' '}
                        {i.pending ? (
                          <Badge tone="amber">Not dispensed</Badge>
                        ) : (
                          <Badge tone="green">Dispensed {i.dispensed.quantity}</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {sections.lab && (
          <Card title="Lab and radiology">
            {sections.lab.length === 0 && <Empty>No tests ordered.</Empty>}
            <ul className="divide-y divide-ink-100">
              {sections.lab.map((o) => (
                <li key={o.id} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{o.test.name}</span>
                    <Badge tone={o.status === 'released' ? 'green' : 'slate'}>
                      {o.status.replace('_', ' ')}
                    </Badge>
                  </div>
                  <span className="block text-xs text-ink-500">
                    Ordered {formatDateTime(o.orderedAt)}
                  </span>
                  {o.result && (
                    <div className="mt-1">
                      {o.result.impression && <p>{o.result.impression}</p>}
                      {o.result.values.map((v) => (
                        <span key={v.name} className="mr-3 inline-flex items-center gap-1">
                          {v.name}: {v.value} {v.unit}
                          {v.flag && v.flag !== 'normal' && (
                            <Badge tone={FLAG_TONE[v.flag]}>{v.flag}</Badge>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {sections.encounters && (
          <Card title="Visits">
            {sections.encounters.length === 0 && <Empty>No visits.</Empty>}
            <ul className="divide-y divide-ink-100">
              {sections.encounters.map((e) => (
                <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span>
                    {VISIT[e.visitType] ?? e.visitType} · {e.branch}
                    {e.doctor ? ` · ${e.doctor}` : ''}
                  </span>
                  <span className="text-xs text-ink-500">
                    {formatDateTime(e.startedAt)} · {e.status}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {sections.admissions && (
          <Card title="Admissions">
            {sections.admissions.length === 0 && <Empty>No admissions.</Empty>}
            <ul className="divide-y divide-ink-100">
              {sections.admissions.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span>
                    {a.ward} · {a.bedCode}
                    {a.doctor ? ` · ${a.doctor}` : ''}
                  </span>
                  <span className="text-xs text-ink-500">
                    {formatDateTime(a.admittedAt)} · {a.status}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
