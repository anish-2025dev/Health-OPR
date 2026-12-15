import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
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
  Select,
  Spinner,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import {
  FLAG,
  RANGE_SOURCE_HINT,
  VITAL_FIELDS,
  nursingApi,
  showValue,
  useNursingAccess,
  useRefreshNursing,
} from './nursing-api';

export const FlagBadge = ({ flag }) =>
  flag && FLAG[flag] ? <Badge tone={FLAG[flag].tone}>{FLAG[flag].label}</Badge> : null;

export const AlertsBadge = ({ alerts }) =>
  alerts > 0 ? (
    <Badge tone="red">{alerts} outside range</Badge>
  ) : (
    <Badge tone="green">All in range</Badge>
  );

const TABS = [
  ['ward', 'Ward patients'],
  ['ranges', 'Alert ranges'],
];

/** Nursing station (HMS P6): patients in a bed now with their latest readings, and alert ranges. */
export function NursingPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'ranges' ? 'ranges' : 'ward';
  return (
    <>
      <PageHeader
        title="Nursing station"
        description="Vital signs and nursing notes for admitted patients. Readings outside your alert ranges are flagged."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Nursing sections">
        {TABS.map(([k, label]) => (
          <Button
            key={k}
            role="tab"
            aria-selected={tab === k}
            variant={tab === k ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setParams(k === 'ward' ? {} : { tab: k })}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === 'ward' ? <WardPatients /> : <Ranges />}
    </>
  );
}

// ----------------------------------------------------------------------------- ward patients
function WardPatients() {
  const { canRecord } = useNursingAccess();
  const [wardId, setWardId] = useState('');
  const list = useQuery({
    queryKey: ['nursing', 'patients'],
    queryFn: () => nursingApi.patients(),
  });
  const rows = list.data?.data ?? [];
  const wards = [...new Map(rows.map((r) => [r.admission.ward.id, r.admission.ward])).values()];
  // Who needs a nurse first: readings outside range, then no readings yet, then all in range
  // (review 2026-12-15: ten full cards were 4.5 phone screens). The API order stays within each.
  const need = (r) => (r.latest ? (r.latest.alerts > 0 ? 0 : 2) : 1);
  const shown = (wardId ? rows.filter((r) => r.admission.ward.id === wardId) : rows)
    .map((r, i) => [r, i])
    .sort(([a, i], [b, j]) => need(a) - need(b) || i - j)
    .map(([r]) => r);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Ward"
          className="w-56"
          value={wardId}
          onChange={(e) => setWardId(e.target.value)}
        >
          <option value="">All wards</option>
          {wards.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
        <span className="text-sm text-ink-600">
          {shown.length} {shown.length === 1 ? 'patient' : 'patients'} in a bed
        </span>
      </div>
      {list.data && !list.data.rangesSet && (
        <Alert tone="amber">
          No alert ranges are set, so no reading is flagged. A manager sets them under Alert ranges.
        </Alert>
      )}
      {list.isPending && <Spinner />}
      <ErrorMessage error={list.error} />
      {list.data && shown.length === 0 && (
        <Card>
          <p className="text-sm text-ink-500">No admitted patients here.</p>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {shown.map((r) => (
          <PatientCard key={r.admission.id} row={r} canRecord={canRecord} />
        ))}
      </div>
    </div>
  );
}

function PatientCard({ row, canRecord }) {
  const { admission: a, latest } = row;
  // All in range: the readings fold into one line until asked for.
  const calm = Boolean(latest) && latest.alerts === 0;
  const [open, setOpen] = useState(false);
  return (
    <Card
      title={a.patient.fullName}
      actions={latest ? <AlertsBadge alerts={latest.alerts} /> : <Badge>No readings yet</Badge>}
    >
      <p className="text-xs text-ink-600">
        {a.patient.patientNumber} · {a.ward.name} · Bed {a.bed.bedCode}
        {a.attendingDoctor ? ` · ${a.attendingDoctor}` : ''}
      </p>
      {calm && !open && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-ink-600">
          Last reading {formatDateTime(latest.recordedAt)} · {row.readingsLast24h} in the last 24 h
          <Button size="sm" variant="ghost" aria-expanded={false} onClick={() => setOpen(true)}>
            Show readings
          </Button>
        </p>
      )}
      {latest && (!calm || open) ? (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            {VITAL_FIELDS.filter((v) => latest.vitals[v.key] !== null).map((v) => (
              <div key={v.key}>
                <dt className="text-xs text-ink-500">{v.short}</dt>
                <dd className="flex flex-wrap items-center gap-1 font-semibold text-ink-900">
                  {showValue(latest.vitals[v.key])}
                  <span className="text-xs font-normal text-ink-500">{v.unit}</span>
                  {(latest.flags[v.key] === 'low' || latest.flags[v.key] === 'high') && (
                    <FlagBadge flag={latest.flags[v.key]} />
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-ink-500">
            Last reading {formatDateTime(latest.recordedAt)}
            {latest.recordedBy ? ` by ${latest.recordedBy}` : ''} · {row.readingsLast24h} in the
            last 24 h
          </p>
        </>
      ) : (
        !latest && (
          <p className="mt-3 text-sm text-ink-500">No readings recorded during this stay yet.</p>
        )
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link
          to={`/nursing/admissions/${a.id}`}
          className="inline-flex min-h-11 items-center sm:min-h-0 text-sm font-semibold text-brand-700 hover:underline"
        >
          Open chart
        </Link>
        {canRecord && (
          <Link
            to={`/nursing/admissions/${a.id}?record=1`}
            className="inline-flex min-h-11 items-center sm:min-h-0 text-sm font-semibold text-brand-700 hover:underline"
          >
            Record vitals
          </Link>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------------------------ ranges
function Ranges() {
  const { canManage } = useNursingAccess();
  const ranges = useQuery({ queryKey: ['nursing', 'ranges'], queryFn: nursingApi.ranges });
  return (
    <Card title="Vital sign alert ranges">
      <p className="mb-3 text-sm text-ink-600">{RANGE_SOURCE_HINT}</p>
      {ranges.isPending && <Spinner />}
      <ErrorMessage error={ranges.error} />
      {ranges.data &&
        (canManage ? (
          <RangesForm ranges={ranges.data.data} />
        ) : (
          <RangesTable ranges={ranges.data.data} />
        ))}
    </Card>
  );
}

const shown = (v) => (v === null ? '—' : showValue(v));

function RangesTable({ ranges }) {
  const note = ranges.find((r) => r.note)?.note;
  return (
    <>
      {note && <p className="mb-3 text-sm font-semibold text-ink-800">{note}</p>}
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="text-xs uppercase text-ink-500">
          <tr>
            <th className="py-2 pr-3">Vital sign</th>
            <th className="py-2 pr-3">Low below</th>
            <th className="py-2 pr-3">High above</th>
            <th className="py-2 pr-3">Unit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {ranges.map((r) => (
            <tr key={r.vital}>
              <td className="py-2 pr-3">{r.label}</td>
              <td className="py-2 pr-3">{shown(r.low)}</td>
              <td className="py-2 pr-3">{shown(r.high)}</td>
              <td className="py-2 pr-3 text-ink-500">{r.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function RangesForm({ ranges }) {
  const refresh = useRefreshNursing();
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      ranges.map((r) => [
        r.vital,
        {
          low: r.low === null ? '' : showValue(r.low),
          high: r.high === null ? '' : showValue(r.high),
        },
      ]),
    ),
  );
  const [note, setNote] = useState(ranges.find((r) => r.note)?.note ?? '');
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: nursingApi.saveRanges,
    onSuccess: () => {
      setSaved(true);
      refresh();
    },
  });
  const set = (vital, end, v) => {
    setSaved(false);
    setValues((all) => ({ ...all, [vital]: { ...all[vital], [end]: v } }));
  };
  const submit = (e) => {
    e.preventDefault();
    save.mutate({
      ranges: ranges.map((r) => ({
        vital: r.vital,
        low: values[r.vital].low.trim() || null,
        high: values[r.vital].high.trim() || null,
      })),
      note: note.trim() || null,
    });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {saved && <Alert tone="green">Alert ranges saved.</Alert>}
      <ErrorMessage error={save.error} />
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs uppercase text-ink-500">
          <tr>
            <th className="py-2 pr-3">Vital sign</th>
            <th className="py-2 pr-3">Low below</th>
            <th className="py-2 pr-3">High above</th>
            <th className="py-2 pr-3">Unit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {ranges.map((r) => (
            <tr key={r.vital}>
              <td className="py-2 pr-3">{r.label}</td>
              <td className="py-2 pr-3">
                <Input
                  aria-label={`${r.label} low`}
                  className="w-28"
                  inputMode="decimal"
                  value={values[r.vital].low}
                  onChange={(e) => set(r.vital, 'low', e.target.value)}
                />
              </td>
              <td className="py-2 pr-3">
                <Input
                  aria-label={`${r.label} high`}
                  className="w-28"
                  inputMode="decimal"
                  value={values[r.vital].high}
                  onChange={(e) => set(r.vital, 'high', e.target.value)}
                />
              </td>
              <td className="py-2 pr-3 text-ink-500">{r.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field
        label="Note shown with the ranges"
        htmlFor="ranges-note"
        hint="For example who approved them and when. Leave a side empty for no alert on that side."
      >
        <Input id="ranges-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" disabled={save.isPending}>
        Save ranges
      </Button>
    </form>
  );
}
