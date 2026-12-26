import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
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
  FLUID_FIELDS,
  RANGE_SOURCE_HINT,
  VITAL_FIELDS,
  newRequestKey,
  nursingApi,
  showValue,
  useNursingAccess,
  useRefreshNursing,
} from './nursing-api';
import { AlertsBadge, FlagBadge } from './NursingPage';

const textareaClass =
  'block w-full rounded-xl border border-field bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-[3px] focus:ring-reward';

/** The vitals chart of one stay: record readings, correct one, trend and full table. */
export function NursingChartPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { canRecord } = useNursingAccess();
  const [form, setForm] = useState(params.get('record') ? { mode: 'record' } : null);
  const [done, setDone] = useState(null);
  const chart = useQuery({
    queryKey: ['nursing', 'chart', id],
    queryFn: () => nursingApi.chart(id),
  });
  if (chart.isPending) return <Spinner />;
  if (chart.error) return <ErrorMessage error={chart.error} />;
  const { admission: a, data, ranges } = chart.data;
  const active = a.status === 'admitted';
  const current = data.filter((o) => !o.correctedById);
  const finish = (obs, mode) => {
    setForm(null);
    setDone({ obs, mode });
  };
  return (
    <>
      <PageHeader
        title={a.patient.fullName}
        description={`${a.patient.patientNumber} · ${a.ward.name} · Bed ${a.bed.bedCode} · admitted ${formatDateTime(a.admittedAt)}${a.attendingDoctor ? ` · ${a.attendingDoctor}` : ''}`}
        actions={
          <Link to="/nursing" className="text-sm font-semibold text-brand-700 hover:underline">
            Back to the nursing station
          </Link>
        }
      />
      <div className="space-y-6">
        {!active && (
          <Alert tone="amber">This stay has ended ({a.status}); its chart is read-only.</Alert>
        )}
        {done && (
          <Alert tone={done.obs.alerts > 0 ? 'amber' : 'green'}>
            {done.mode === 'correct' ? 'Correction saved.' : 'Readings saved.'}{' '}
            {done.obs.alerts > 0
              ? `${done.obs.alerts} outside the alert range: inform the doctor as your ward instructions say.`
              : 'All recorded readings are inside the alert ranges.'}
          </Alert>
        )}
        {canRecord && active && !form && (
          <Button onClick={() => setForm({ mode: 'record' })}>Record vitals</Button>
        )}
        {canRecord && active && form && (
          <VitalsForm
            key={form.original?.id ?? 'new'}
            admissionId={a.id}
            original={form.original}
            onCancel={() => setForm(null)}
            onDone={(obs) => finish(obs, form.original ? 'correct' : 'record')}
          />
        )}
        <Trend observations={current} ranges={ranges} />
        <Card title="All readings">
          {data.length === 0 && <p className="text-sm text-ink-500">No readings yet.</p>}
          {data.length > 0 && (
            <ReadingsTable
              rows={data}
              canCorrect={canRecord && active}
              onCorrect={(o) => {
                setDone(null);
                setForm({ mode: 'correct', original: o });
              }}
            />
          )}
          <p className="mt-3 text-xs text-ink-500">{RANGE_SOURCE_HINT}</p>
        </Card>
        <MarCard admissionId={a.id} canRecord={canRecord && active} />
      </div>
    </>
  );
}

const MAR_TONE = { given: 'green', missed: 'red', held: 'amber', refused: 'slate' };

function MarCard({ admissionId, canRecord }) {
  const refresh = useRefreshNursing();
  const [medicineName, setMedicineName] = useState('');
  const [doseGiven, setDoseGiven] = useState('');
  const [route, setRoute] = useState('');
  const [status, setStatus] = useState('given');
  const [note, setNote] = useState('');
  const [administeredAt, setAdministeredAt] = useState('');
  const [key, setKey] = useState(newRequestKey);
  const mar = useQuery({
    queryKey: ['nursing', 'mar', admissionId],
    queryFn: () => nursingApi.mar(admissionId),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () =>
      nursingApi.recordMar(
        admissionId,
        {
          medicineName: medicineName.trim(),
          doseGiven: doseGiven.trim() || null,
          route: route.trim() || null,
          status,
          note: note.trim() || null,
          ...(administeredAt ? { administeredAt: new Date(administeredAt).toISOString() } : {}),
        },
        key,
      ),
    onSuccess: () => {
      setMedicineName('');
      setDoseGiven('');
      setRoute('');
      setStatus('given');
      setNote('');
      setAdministeredAt('');
      setKey(newRequestKey());
      refresh();
    },
  });
  const rows = mar.data?.data ?? [];
  return (
    <Card title="Medication Administration Record (MAR)">
      {canRecord && (
        <form
          className="mb-4 grid gap-3 sm:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Medicine" htmlFor="mar-med">
            <Input
              id="mar-med"
              required
              minLength={2}
              value={medicineName}
              onChange={(e) => setMedicineName(e.target.value)}
            />
          </Field>
          <Field label={status === 'given' ? 'Dose *' : 'Dose (optional)'} htmlFor="mar-dose">
            <Input
              id="mar-dose"
              required={status === 'given'}
              placeholder="e.g. 500 mg"
              value={doseGiven}
              onChange={(e) => setDoseGiven(e.target.value)}
            />
          </Field>
          <Field label="Route" htmlFor="mar-route">
            <Input
              id="mar-route"
              placeholder="Oral / IV"
              value={route}
              onChange={(e) => setRoute(e.target.value)}
            />
          </Field>
          <Field label="Status" htmlFor="mar-status">
            <Select id="mar-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="given">Given</option>
              <option value="missed">Missed</option>
              <option value="held">Held</option>
              <option value="refused">Refused</option>
            </Select>
          </Field>
          <Field label={status === 'given' ? 'Note (optional)' : 'Reason *'} htmlFor="mar-note">
            <Input
              id="mar-note"
              required={status !== 'given'}
              minLength={status !== 'given' ? 3 : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-end gap-3 sm:col-span-5">
            <Field label="Time given (optional)" htmlFor="mar-time">
              <Input
                id="mar-time"
                type="datetime-local"
                className="w-60"
                value={administeredAt}
                onChange={(e) => setAdministeredAt(e.target.value)}
              />
            </Field>
            <Button type="submit" disabled={save.isPending}>
              Record dose
            </Button>
          </div>
          <div className="sm:col-span-5">
            <ErrorMessage error={save.error} />
          </div>
        </form>
      )}
      {mar.isPending && <Spinner />}
      <ErrorMessage error={mar.error} />
      {!mar.isPending && !mar.error && rows.length === 0 && (
        <p className="text-sm text-ink-500">No medication administrations recorded yet.</p>
      )}
      {!mar.isPending && !mar.error && rows.length > 0 && (
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-ink-500">
            <tr>
              <th className="py-2 pr-3">Time</th>
              <th className="py-2 pr-3">Medicine</th>
              <th className="py-2 pr-3">Dose / Route</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Nurse</th>
              <th className="py-2">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="py-2 pr-3">{formatDateTime(m.administeredAt)}</td>
                <td className="py-2 pr-3 font-medium">{m.medicineName}</td>
                <td className="py-2 pr-3">
                  {[m.doseGiven, m.route].filter(Boolean).join(' · ') || '—'}
                </td>
                <td className="py-2 pr-3">
                  <Badge tone={MAR_TONE[m.status]}>{m.status}</Badge>
                </td>
                <td className="py-2 pr-3">{m.nurseName ?? '—'}</td>
                <td className="py-2">{m.note ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------- the form
const FIELDS = [...VITAL_FIELDS, ...FLUID_FIELDS];
const valueOf = (o, f) =>
  f.key ? o.vitals[f.key] : f.field === 'intakeMl' ? o.intakeMl : o.outputMl;

function VitalsForm({ admissionId, original, onCancel, onDone }) {
  const refresh = useRefreshNursing();
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      FIELDS.map((f) => [f.field, original ? showValue(valueOf(original, f)) : '']),
    ),
  );
  const [note, setNote] = useState(original?.note ?? '');
  const [takenAt, setTakenAt] = useState('');
  const [reason, setReason] = useState('');
  // One key per form: a double click or a retry after a lost reply records once.
  const [requestKey] = useState(newRequestKey);
  const save = useMutation({
    mutationFn: (body) =>
      original
        ? nursingApi.correct(original.id, body, requestKey)
        : nursingApi.record(admissionId, body, requestKey),
    onSuccess: (obs) => {
      refresh();
      onDone(obs);
    },
  });
  const submit = (e) => {
    e.preventDefault();
    const body = {};
    for (const f of FIELDS) {
      const v = values[f.field].trim();
      if (v) body[f.field] = v;
    }
    if (note.trim()) body.note = note.trim();
    if (takenAt) body.recordedAt = new Date(takenAt).toISOString();
    if (original) body.reason = reason.trim();
    save.mutate(body);
  };
  return (
    <Card title={original ? 'Correct a reading' : 'Record vitals'}>
      {original && (
        <p className="mb-3 text-sm text-ink-600">
          Correcting the reading of {formatDateTime(original.recordedAt)}. Enter the full corrected
          readings; the original stays in the chart, marked as corrected.
        </p>
      )}
      <ErrorMessage error={save.error} />
      <form onSubmit={submit} className="mt-2 space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {FIELDS.map((f) => (
            <Field
              key={f.field}
              label={f.unit ? `${f.label} (${f.unit})` : f.label}
              htmlFor={`v-${f.field}`}
            >
              <Input
                id={`v-${f.field}`}
                inputMode="decimal"
                value={values[f.field]}
                onChange={(e) => setValues((all) => ({ ...all, [f.field]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <Field label="Nursing note" htmlFor="v-note">
          <textarea
            id="v-note"
            rows={2}
            maxLength={2000}
            className={textareaClass}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {!original && (
          <Field
            label="Time taken"
            htmlFor="v-time"
            hint="Leave empty for now (late entries keep the time they are entered too)."
          >
            <Input
              id="v-time"
              type="datetime-local"
              className="w-64"
              value={takenAt}
              onChange={(e) => setTakenAt(e.target.value)}
            />
          </Field>
        )}
        {original && (
          <Field label="Reason for the correction" htmlFor="v-reason">
            <Input id="v-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending || (original && reason.trim().length < 3)}>
            {original ? 'Save correction' : 'Save readings'}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------------------------- table
function ReadingsTable({ rows, canCorrect, onCorrect }) {
  return (
    <table className="w-full min-w-[980px] text-left text-sm">
      <thead className="text-xs uppercase text-ink-500">
        <tr>
          <th className="py-2 pr-3">Taken</th>
          {VITAL_FIELDS.map((v) => (
            <th key={v.key} className="py-2 pr-3">
              {v.short}
            </th>
          ))}
          <th className="py-2 pr-3">In / out ml</th>
          <th className="py-2 pr-3">Note</th>
          <th className="py-2 pr-3" />
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-100">
        {rows.map((o) => {
          const replaced = Boolean(o.correctedById);
          const late = new Date(o.enteredAt) - new Date(o.recordedAt) > 3_600_000;
          return (
            <tr key={o.id} className={replaced ? 'text-ink-400' : undefined}>
              <td className="py-2 pr-3 align-top text-xs">
                {formatDateTime(o.recordedAt)}
                {o.recordedBy && <span className="block text-ink-500">{o.recordedBy}</span>}
                {late && (
                  <span className="block text-ink-500">entered {formatDateTime(o.enteredAt)}</span>
                )}
                <span className="mt-1 flex flex-wrap gap-1">
                  {replaced && <Badge>Corrected</Badge>}
                  {o.correctsId && <Badge tone="brand">Correction</Badge>}
                  {!replaced && <AlertsBadge alerts={o.alerts} />}
                </span>
              </td>
              {VITAL_FIELDS.map((v) => (
                <td key={v.key} className="py-2 pr-3 align-top">
                  {o.vitals[v.key] === null ? (
                    <span className="text-ink-300">—</span>
                  ) : (
                    <span className={replaced ? 'line-through' : undefined}>
                      {showValue(o.vitals[v.key])}
                    </span>
                  )}
                  {!replaced && (o.flags[v.key] === 'low' || o.flags[v.key] === 'high') && (
                    <span className="block">
                      <FlagBadge flag={o.flags[v.key]} />
                    </span>
                  )}
                </td>
              ))}
              <td className="py-2 pr-3 align-top text-xs">
                {o.intakeMl ?? '—'} / {o.outputMl ?? '—'}
              </td>
              <td className="max-w-xs py-2 pr-3 align-top text-xs">
                {o.note}
                {o.correctionReason && (
                  <span className="block text-ink-500">Correction: {o.correctionReason}</span>
                )}
              </td>
              <td className="py-2 pr-3 align-top">
                {canCorrect && !replaced && (
                  <Button size="sm" variant="ghost" onClick={() => onCorrect(o)}>
                    Correct
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------------------------- trend
const TREND = ['pulse', 'temperature', 'spo2', 'bp_systolic'];

/** Small single-series trend lines (oldest to newest); the table above stays the full record. */
function Trend({ observations, ranges }) {
  const series = TREND.map((key) => ({
    vital: VITAL_FIELDS.find((v) => v.key === key),
    range: ranges.find((r) => r.vital === key),
    points: observations
      .filter((o) => o.vitals[key] !== null)
      .map((o) => ({
        at: new Date(o.recordedAt).getTime(),
        v: Number(o.vitals[key]),
        flag: o.flags[key],
        o,
      }))
      .sort((x, y) => x.at - y.at),
  })).filter((s) => s.points.length >= 2);
  if (!series.length) return null;
  return (
    <Card title="Trend">
      <div className="grid gap-4 sm:grid-cols-2">
        {series.map((s) => (
          <Sparkline key={s.vital.key} {...s} />
        ))}
      </div>
    </Card>
  );
}

function Sparkline({ vital, range, points }) {
  const W = 320;
  const H = 90;
  const pad = 8;
  const low = range?.low === null || range?.low === undefined ? null : Number(range.low);
  const high = range?.high === null || range?.high === undefined ? null : Number(range.high);
  const vals = [
    ...points.map((p) => p.v),
    ...(low === null ? [] : [low]),
    ...(high === null ? [] : [high]),
  ];
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const t0 = points[0].at;
  const t1 = points[points.length - 1].at;
  const x = (t) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * pad);
  const y = (v) => H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
  const last = points[points.length - 1];
  const outside = points.filter((p) => p.flag === 'low' || p.flag === 'high').length;
  const label = `${vital.label}: ${points.length} readings, latest ${last.v} ${vital.unit}${outside ? `, ${outside} outside the alert range` : ''}`;
  return (
    <figure>
      <figcaption className="mb-1 flex items-baseline justify-between text-xs text-ink-600">
        <span className="font-semibold text-ink-800">
          {vital.label} ({vital.unit})
        </span>
        <span>
          latest {last.v}
          {outside > 0 && ` · ${outside} outside range`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" role="img" aria-label={label}>
        {low !== null && high !== null && (
          <rect
            x={pad}
            width={W - 2 * pad}
            y={y(high)}
            height={Math.max(1, y(low) - y(high))}
            className="fill-ink-100"
          />
        )}
        <polyline
          fill="none"
          strokeWidth="2"
          strokeLinejoin="round"
          className="stroke-brand-600"
          points={points.map((p) => `${x(p.at)},${y(p.v)}`).join(' ')}
        />
        {points.map((p) => {
          const alert = p.flag === 'low' || p.flag === 'high';
          return (
            <circle
              key={p.o.id}
              cx={x(p.at)}
              cy={y(p.v)}
              r={alert ? 4.5 : 2.5}
              strokeWidth="2"
              className={alert ? 'fill-danger-600 stroke-surface' : 'fill-brand-600 stroke-surface'}
            >
              <title>{`${formatDateTime(p.o.recordedAt)}: ${p.v} ${vital.unit}${alert ? ` (${p.flag})` : ''}`}</title>
            </circle>
          );
        })}
      </svg>
    </figure>
  );
}
