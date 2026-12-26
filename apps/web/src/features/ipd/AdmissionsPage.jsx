import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';
import {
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
import { useShowMore } from '@/lib/use-show-more';
import { ShowMoreButton } from '@/components/ShowMore';
import { BedBoard } from './BedBoard';
import { ADMISSION_STATUS, BED_STATUS, WARD_TYPE, ipdApi, newRequestKey } from './ipd-api';

const textareaClass =
  'block w-full rounded-xl border border-field bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-[3px] focus:ring-reward';

/**
 * Admissions & beds (HMS P2): bed board per ward, admit / transfer / discharge, the admissions
 * list, and ward and bed setup for managers. The API enforces every rule; this page only hides
 * actions the signed-in person cannot take.
 */
export function AdmissionsPage() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  const canManage = auth.can('ipd.manage') && writable;
  const canNotes = auth.can('ipd.notes');
  const isManager = canManage && auth.can('doctors.manage');
  const [selectedBed, setSelectedBed] = useState(null);
  const [admitOpen, setAdmitOpen] = useState(false);
  const [listStatus, setListStatus] = useState('admitted');

  const wards = useQuery({ queryKey: ['ipd', 'wards'], queryFn: ipdApi.wards });
  const beds = useQuery({ queryKey: ['ipd', 'beds'], queryFn: ipdApi.beds });
  const admissions = useQuery({
    queryKey: ['ipd', 'admissions', listStatus],
    queryFn: () => ipdApi.admissions(listStatus),
  });
  const discharged = useQuery({
    queryKey: ['ipd', 'admissions', 'discharged'],
    queryFn: () => ipdApi.admissions('discharged'),
  });
  const list = useShowMore(admissions.data?.data);

  const bedList = beds.data?.data ?? [];
  const maintenanceCount = bedList.filter((b) => b.status === 'maintenance').length;
  const bed = bedList.find((b) => b.id === selectedBed) ?? null;
  const select = (id) => {
    setSelectedBed(id);
    setAdmitOpen(false);
  };

  return (
    <>
      <PageHeader
        title="Admissions & beds"
        description="Who is in which bed, admissions, transfers and discharges."
        actions={
          canManage && (
            <Button onClick={() => (setAdmitOpen(true), setSelectedBed(null))}>
              Admit patient
            </Button>
          )
        }
      />
      {beds.data && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            [
              'Total beds',
              bedList.length,
              maintenanceCount > 0 ? `${maintenanceCount} in maintenance` : null,
            ],
            ['Occupied', bedList.filter((b) => b.status === 'occupied').length, null],
            ['Available', bedList.filter((b) => b.status === 'available').length, null],
            ['Discharged', discharged.data?.data.length ?? 0, null],
          ].map(([label, n, hint]) => (
            <div key={label} className="tile lift p-4">
              <p className="text-xs text-ink-500">{label}</p>
              <p className="text-2xl font-semibold text-ink-900">{n}</p>
              {hint && <p className="text-xs text-ink-500">{hint}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-6">
          {(wards.isPending || beds.isPending) && <Spinner />}
          <ErrorMessage error={wards.error ?? beds.error} />
          {wards.data && beds.data && (
            <BedBoard
              wards={wards.data.data}
              beds={bedList}
              selectedId={selectedBed}
              onSelect={select}
            />
          )}
        </div>
        <div className="min-w-0 space-y-6">
          {admitOpen && canManage && (
            <AdmitForm
              beds={bedList}
              wards={wards.data?.data ?? []}
              canNotes={canNotes}
              onDone={() => setAdmitOpen(false)}
            />
          )}
          {bed && (
            <BedPanel
              key={bed.id}
              bed={bed}
              beds={bedList}
              wards={wards.data?.data ?? []}
              canManage={canManage}
              canNotes={canNotes}
              onClose={() => setSelectedBed(null)}
            />
          )}
          {!admitOpen && !bed && (
            <Card title="Bed details">
              <p className="text-sm text-ink-600">
                Select a bed on the board to see what you can do.
              </p>
            </Card>
          )}
        </div>
      </div>

      <div className="mt-6">
        <Card
          title="Admissions"
          actions={
            <Select
              aria-label="Show admissions"
              className="w-44"
              value={listStatus}
              onChange={(e) => setListStatus(e.target.value)}
            >
              <option value="admitted">In hospital now</option>
              <option value="discharged">Discharged</option>
            </Select>
          }
        >
          {admissions.isPending && <Spinner />}
          <ErrorMessage error={admissions.error} />
          {admissions.data?.data.length === 0 && (
            <p className="text-sm text-ink-500">No admissions to show.</p>
          )}
          {admissions.data?.data.length > 0 && (
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase text-ink-500">
                <tr>
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Ward / bed</th>
                  <th className="py-2 pr-3">Doctor</th>
                  <th className="py-2 pr-3">Admitted</th>
                  <th className="py-2 pr-3">
                    {listStatus === 'discharged' ? 'Discharged' : 'Status'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {list.shown.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3">
                      <span className="font-medium">{a.patient.fullName}</span>
                      <span className="block text-xs text-ink-500">{a.patient.patientNumber}</span>
                    </td>
                    <td className="py-2 pr-3">
                      {a.ward.name} · {a.bed.bedCode}
                    </td>
                    <td className="py-2 pr-3">{a.attendingDoctor?.displayName ?? '—'}</td>
                    <td className="py-2 pr-3">{formatDateTime(a.admittedAt)}</td>
                    <td className="py-2 pr-3">
                      {a.status === 'discharged' ? (
                        formatDateTime(a.dischargedAt)
                      ) : (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <Badge tone={ADMISSION_STATUS[a.status]?.tone}>
                            {ADMISSION_STATUS[a.status]?.label ?? a.status}
                          </Badge>
                          <Button size="sm" variant="secondary" onClick={() => select(a.bed.id)}>
                            Open bed
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ShowMoreButton hidden={list.hidden} onClick={list.more} />
        </Card>
      </div>

      {isManager && (
        <div className="mt-6">
          <WardSetup wards={wards.data?.data ?? []} />
        </div>
      )}
    </>
  );
}

const useRefreshIpd = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['ipd'] });
};

// ------------------------------------------------------------------------------- admit form
function PatientSearch({ value, onChange }) {
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['patients', 'search', term],
    queryFn: () => ipdApi.searchPatients(term),
    enabled: term.trim().length >= 2,
  });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-outline px-3 py-2 text-sm">
        <span>
          <span className="font-medium">{value.fullName}</span>{' '}
          <span className="text-ink-500">{value.patientNumber}</span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Input
        id="ipd-patient"
        placeholder="Name or patient number"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      {found.isFetching && <Spinner />}
      <ErrorMessage error={found.error} />
      {found.data?.data.length === 0 && <p className="text-xs text-ink-500">No patient found.</p>}
      <ul className="divide-y divide-ink-100">
        {found.data?.data.slice(0, 8).map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-sunk"
              onClick={() => onChange(p)}
            >
              {p.fullName} <span className="text-xs text-ink-500">{p.patientNumber}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AdmitForm({ beds, wards, canNotes, onDone, presetBed }) {
  const refresh = useRefreshIpd();
  const [requestKey] = useState(newRequestKey);
  const [patient, setPatient] = useState(null);
  const [wardId, setWardId] = useState(presetBed?.ward.id ?? '');
  const [bedId, setBedId] = useState(presetBed?.id ?? '');
  const [doctorId, setDoctorId] = useState('');
  const [notes, setNotes] = useState('');
  const doctors = useQuery({ queryKey: ['doctors', 'active'], queryFn: ipdApi.doctors });
  const freeBeds = beds.filter(
    (b) => b.status === 'available' && (!wardId || b.ward.id === wardId),
  );
  const chosenBed = beds.find((b) => b.id === bedId);
  const branchDoctors = (doctors.data?.data ?? []).filter(
    (d) => !chosenBed || d.branch.id === chosenBed.branchId,
  );
  const save = useMutation({
    mutationFn: () =>
      ipdApi.admit(
        {
          patientId: patient.id,
          bedId,
          attendingDoctorId: doctorId || null,
          ...(canNotes && notes.trim() ? { admissionNotes: notes.trim() } : {}),
        },
        requestKey,
      ),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
  return (
    <Card title={presetBed ? `Admit to bed ${presetBed.bedCode}` : 'Admit patient'}>
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Patient" htmlFor="ipd-patient">
          <PatientSearch value={patient} onChange={setPatient} />
        </Field>
        {!presetBed && (
          <>
            <Field label="Ward" htmlFor="ipd-ward">
              <Select
                id="ipd-ward"
                value={wardId}
                onChange={(e) => (setWardId(e.target.value), setBedId(''))}
              >
                <option value="">Any ward</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({WARD_TYPE[w.wardType] ?? w.wardType})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Bed" htmlFor="ipd-bed">
              <Select
                id="ipd-bed"
                required
                value={bedId}
                onChange={(e) => setBedId(e.target.value)}
              >
                <option value="">Choose a free bed</option>
                {freeBeds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bedCode} · {b.ward.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        <Field label="Attending doctor (optional)" htmlFor="ipd-doctor">
          <Select id="ipd-doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
            <option value="">Not assigned yet</option>
            {branchDoctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.displayName}
              </option>
            ))}
          </Select>
        </Field>
        {canNotes && (
          <Field label="Admission notes (optional)" htmlFor="ipd-notes">
            <textarea
              id="ipd-notes"
              rows={3}
              maxLength={2000}
              className={textareaClass}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!patient || !bedId || save.isPending}>
            Admit
          </Button>
          <Button variant="secondary" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------------------- bed panel
function BedPanel({ bed, beds, wards, canManage, canNotes, onClose }) {
  const refresh = useRefreshIpd();
  const status = useMutation({
    mutationFn: (next) => ipdApi.setBedStatus(bed.id, next),
    onSuccess: refresh,
  });
  const s = BED_STATUS[bed.status];
  return (
    <div className="space-y-6">
      <Card
        title={`Bed ${bed.bedCode}`}
        actions={
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        }
      >
        <p className="text-sm text-ink-700">
          {bed.ward.name} · <span className="font-semibold">{s.label}</span>
        </p>
        {bed.admission && (
          <p className="mt-2 text-sm">
            <span className="font-medium">{bed.admission.patient.fullName}</span>{' '}
            <span className="text-ink-500">{bed.admission.patient.patientNumber}</span>
            <span className="block text-xs text-ink-500">
              Admitted {formatDateTime(bed.admission.admittedAt)}
            </span>
          </p>
        )}
        <ErrorMessage error={status.error} />
        {canManage && bed.status === 'available' && (
          <div className="mt-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={status.isPending}
              onClick={() => status.mutate('maintenance')}
            >
              Put under maintenance
            </Button>
          </div>
        )}
        {canManage && bed.status === 'maintenance' && (
          <div className="mt-3">
            <Button
              size="sm"
              disabled={status.isPending}
              onClick={() => status.mutate('available')}
            >
              Mark as free
            </Button>
          </div>
        )}
      </Card>
      {canManage && bed.status === 'available' && (
        <AdmitForm beds={beds} wards={wards} canNotes={canNotes} presetBed={bed} onDone={onClose} />
      )}
      {canManage && bed.admission && (
        <>
          <TransferForm admissionId={bed.admission.id} bed={bed} beds={beds} onDone={onClose} />
          <DischargeForm bed={bed} canNotes={canNotes} onDone={onClose} />
        </>
      )}
    </div>
  );
}

function TransferForm({ admissionId, bed, beds, onDone }) {
  const refresh = useRefreshIpd();
  const [requestKey] = useState(newRequestKey);
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const free = beds.filter((b) => b.status === 'available' && b.branchId === bed.branchId);
  const save = useMutation({
    mutationFn: () =>
      ipdApi.transfer(admissionId, { bedId: target, reason: reason.trim() || null }, requestKey),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
  return (
    <Card title="Move to another bed">
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="New bed" htmlFor="ipd-target">
          <Select
            id="ipd-target"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Choose a free bed</option>
            {free.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bedCode} · {b.ward.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reason (optional)" htmlFor="ipd-reason">
          <Input id="ipd-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button type="submit" disabled={!target || save.isPending}>
          Move patient
        </Button>
      </form>
    </Card>
  );
}

function DischargeForm({ bed, canNotes, onDone }) {
  const admissionId = bed.admission.id;
  const refresh = useRefreshIpd();
  const [summary, setSummary] = useState('');
  const save = useMutation({
    mutationFn: () =>
      ipdApi.discharge(
        admissionId,
        canNotes && summary.trim() ? { dischargeSummary: summary.trim() } : {},
      ),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
  return (
    <Card title="Discharge">
      <ErrorMessage error={save.error} />
      <form
        className="mt-2 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          // Ends the stay and frees the bed (it can't be undone), so it asks first.
          if (
            window.confirm(
              `Discharge ${bed.admission.patient.fullName} from bed ${bed.bedCode}? This ends the stay and frees the bed.`,
            )
          ) {
            save.mutate();
          }
        }}
      >
        {canNotes && (
          <Field label="Discharge summary (optional)" htmlFor="ipd-summary">
            <textarea
              id="ipd-summary"
              rows={3}
              maxLength={4000}
              className={textareaClass}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </Field>
        )}
        <Button type="submit" variant="danger" disabled={save.isPending}>
          Discharge patient
        </Button>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------------------ ward setup
function WardSetup({ wards }) {
  const refresh = useRefreshIpd();
  const auth = useAuth();
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: ipdApi.branches,
    enabled: auth.can('branches.read'),
  });
  const [ward, setWard] = useState({ name: '', wardType: 'general', branchId: '' });
  const [bedsFor, setBedsFor] = useState({ wardId: '', codes: '' });
  const addWard = useMutation({
    mutationFn: () =>
      ipdApi.addWard({
        name: ward.name.trim(),
        wardType: ward.wardType,
        branchId: ward.branchId || branches.data?.data[0]?.id,
      }),
    onSuccess: () => {
      refresh();
      setWard({ name: '', wardType: 'general', branchId: ward.branchId });
    },
  });
  const addBeds = useMutation({
    mutationFn: () =>
      ipdApi.addBeds({
        wardId: bedsFor.wardId,
        bedCodes: bedsFor.codes.split(/[\s,]+/).filter(Boolean),
      }),
    onSuccess: () => {
      refresh();
      setBedsFor({ wardId: bedsFor.wardId, codes: '' });
    },
  });
  return (
    <Card title="Ward and bed setup">
      <div className="grid gap-6 md:grid-cols-2">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            addWard.mutate();
          }}
        >
          <h3 className="text-sm font-bold text-ink-800">Add a ward</h3>
          <ErrorMessage error={addWard.error} />
          <Field label="Ward name" htmlFor="ward-name">
            <Input
              id="ward-name"
              required
              minLength={2}
              maxLength={100}
              value={ward.name}
              onChange={(e) => setWard({ ...ward, name: e.target.value })}
            />
          </Field>
          <Field label="Type" htmlFor="ward-type">
            <Select
              id="ward-type"
              value={ward.wardType}
              onChange={(e) => setWard({ ...ward, wardType: e.target.value })}
            >
              {Object.entries(WARD_TYPE).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          {branches.data?.data.length > 1 && (
            <Field label="Branch" htmlFor="ward-branch">
              <Select
                id="ward-branch"
                value={ward.branchId || branches.data.data[0].id}
                onChange={(e) => setWard({ ...ward, branchId: e.target.value })}
              >
                {branches.data.data.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Button type="submit" disabled={addWard.isPending}>
            Add ward
          </Button>
        </form>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            addBeds.mutate();
          }}
        >
          <h3 className="text-sm font-bold text-ink-800">Add beds</h3>
          <ErrorMessage error={addBeds.error} />
          <Field label="Ward" htmlFor="beds-ward">
            <Select
              id="beds-ward"
              required
              value={bedsFor.wardId}
              onChange={(e) => setBedsFor({ ...bedsFor, wardId: e.target.value })}
            >
              <option value="">Choose a ward</option>
              {wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Bed codes" htmlFor="beds-codes" hint="Separate with commas, e.g. B13, B14">
            <Input
              id="beds-codes"
              required
              value={bedsFor.codes}
              onChange={(e) => setBedsFor({ ...bedsFor, codes: e.target.value })}
            />
          </Field>
          <Button type="submit" disabled={addBeds.isPending}>
            Add beds
          </Button>
        </form>
      </div>
    </Card>
  );
}
