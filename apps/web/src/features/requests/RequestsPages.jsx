import { useState } from 'react';
import { TabBar } from '@/components/Tabs';
import { useUrlTab } from '@/lib/use-url-tab';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useAuth } from '@/features/auth/auth-context';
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
import { fmtDate } from '@/features/attendance/format';
import { REQUEST_TONE } from '@/features/leave/format';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (t) => (t ? String(t).slice(0, 5) : '');

const SHIFT_REQUEST_TYPES = {
  temporary: 'Temporary change',
  permanent: 'Permanent change',
  swap: 'Swap with a colleague',
};

/** Profile fields an employee can ask to change. HR applies the first four on approval. */
const PROFILE_FIELDS = {
  fullName: { label: 'Full name' },
  email: { label: 'Email address', type: 'email' },
  emergencyContactName: { label: 'Emergency contact name' },
  emergencyContactPhone: { label: 'Emergency contact phone', type: 'tel' },
  other: {
    label: 'Anything else (address, mobile number, other details)',
    hint: 'HR updates these by hand after checking. A new mobile number also changes how you sign in.',
  },
};

function shiftRequestSummary(r) {
  if (r.requestType === 'swap') {
    return `Swap with ${r.swapWithEmployee?.fullName ?? '—'}`;
  }
  const to = r.requestedShift?.name ?? '—';
  const from = r.currentShift?.name ? `${r.currentShift.name} → ` : '';
  const dates =
    r.requestType === 'temporary'
      ? ` · ${fmtDate(r.effectiveFrom)}${r.effectiveTo ? ` – ${fmtDate(r.effectiveTo)}` : ''}`
      : r.effectiveFrom
        ? ` · from ${fmtDate(r.effectiveFrom)}`
        : '';
  return `${from}${to}${dates}`;
}

function DecisionLine({ r }) {
  if (!r.decidedBy) return null;
  return (
    <span className="block text-xs text-ink-500">
      {r.status === 'approved' ? 'Approved' : 'Rejected'} by {r.decidedBy.fullName}{' '}
      {formatDateTime(r.decidedAt)}
      {r.decisionComment && `: ${r.decisionComment}`}
    </span>
  );
}

function ShiftRequestForm({ currentShiftId, onDone }) {
  const queryClient = useQueryClient();
  const options = useQuery({
    queryKey: ['me', 'shift-options'],
    queryFn: () => apiFetch('/me/shift-requests/options'),
  });
  const [form, setForm] = useState({
    requestType: 'temporary',
    requestedShiftId: '',
    swapWithEmployeeId: '',
    effectiveFrom: '',
    effectiveTo: '',
    reason: '',
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const isSwap = form.requestType === 'swap';
  const submit = useMutation({
    mutationFn: () => {
      const body = { requestType: form.requestType, reason: form.reason.trim() };
      if (isSwap) body.swapWithEmployeeId = form.swapWithEmployeeId;
      else body.requestedShiftId = form.requestedShiftId;
      if (form.effectiveFrom) body.effectiveFrom = form.effectiveFrom;
      if (form.effectiveTo && form.requestType === 'temporary') body.effectiveTo = form.effectiveTo;
      return apiFetch('/me/shift-requests', { method: 'POST', body });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me', 'shift-requests'] });
      onDone();
    },
  });
  const ready =
    form.reason.trim().length >= 3 &&
    (isSwap ? form.swapWithEmployeeId : form.requestedShiftId) &&
    (form.requestType !== 'temporary' || form.effectiveFrom);

  if (options.isPending) return <Spinner />;
  if (options.error) return <ErrorMessage error={options.error} />;
  // You can't ask for the shift you already have.
  const shifts = options.data.shifts.filter((x) => x.id !== currentShiftId);

  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate();
      }}
    >
      <Field label="Type" htmlFor="sr-type">
        <Select id="sr-type" value={form.requestType} onChange={set('requestType')}>
          {Object.entries(SHIFT_REQUEST_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      {isSwap ? (
        <Field label="Colleague" htmlFor="sr-with">
          <Select id="sr-with" value={form.swapWithEmployeeId} onChange={set('swapWithEmployeeId')}>
            <option value="">Choose…</option>
            {options.data.colleagues.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName} ({c.shiftName ?? 'no shift'})
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label="Requested shift" htmlFor="sr-shift">
          <Select id="sr-shift" value={form.requestedShiftId} onChange={set('requestedShiftId')}>
            <option value="">Choose…</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({hhmm(s.startTime)}–{hhmm(s.endTime)})
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!isSwap && shifts.length === 0 && (
        <p className="text-sm text-warning-700 sm:col-span-4">
          No other shift is set up yet. Ask HR, or request a swap with a colleague.
        </p>
      )}
      <Field
        label={form.requestType === 'temporary' ? 'From' : 'From (optional)'}
        htmlFor="sr-from"
      >
        <Input
          id="sr-from"
          type="date"
          value={form.effectiveFrom}
          onChange={set('effectiveFrom')}
        />
      </Field>
      {form.requestType === 'temporary' && (
        <Field label="Until (optional)" htmlFor="sr-to">
          <Input
            id="sr-to"
            type="date"
            min={form.effectiveFrom || undefined}
            value={form.effectiveTo}
            onChange={set('effectiveTo')}
          />
        </Field>
      )}
      <div className="sm:col-span-4">
        <Field label="Reason" htmlFor="sr-reason">
          <Input id="sr-reason" value={form.reason} onChange={set('reason')} maxLength={1000} />
        </Field>
      </div>
      <div className="space-y-2 sm:col-span-4">
        <ErrorMessage error={submit.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={!ready || submit.isPending}>
            Send request
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}

/** The fields of `GET /me/profile` an employee can ask HR to change (the form is pre-filled). */
const EDITABLE = ['fullName', 'email', 'emergencyContactName', 'emergencyContactPhone'];

/** Only what differs from the current profile (plus free text) is sent. */
function changedFields(values, initial) {
  const changes = {};
  for (const key of EDITABLE) {
    const v = (values[key] ?? '').trim();
    if (v && v !== (initial[key] ?? '')) changes[key] = v;
  }
  const other = (values.other ?? '').trim();
  if (other) changes.other = other;
  return changes;
}

function ProfileRequestForm({ initial, onDone }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    Object.fromEntries(EDITABLE.map((k) => [k, initial[k] ?? ''])),
  );
  const [reason, setReason] = useState('');
  const changes = changedFields(values, initial);
  const submit = useMutation({
    mutationFn: () =>
      apiFetch('/me/profile-requests', {
        method: 'POST',
        body: { changes, reason: reason.trim() },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      queryClient.invalidateQueries({ queryKey: ['me', 'profile-requests'] });
      onDone();
    },
  });
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate();
      }}
    >
      <p className="text-sm text-ink-600 sm:col-span-2">
        Correct only what is wrong; unchanged details are not sent. HR checks every request before
        anything is updated.
      </p>
      {Object.entries(PROFILE_FIELDS).map(([key, f]) => (
        <div key={key} className={key === 'other' ? 'sm:col-span-2' : ''}>
          <Field label={f.label} htmlFor={`pr-${key}`} hint={f.hint}>
            <Input
              id={`pr-${key}`}
              type={f.type ?? 'text'}
              value={values[key] ?? ''}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              maxLength={key === 'other' ? 1000 : 254}
            />
          </Field>
        </div>
      ))}
      <div className="sm:col-span-2">
        <Field label="Reason" htmlFor="pr-reason">
          <Input id="pr-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <ErrorMessage error={submit.error} />
        <div className="flex gap-2">
          <Button
            type="submit"
            disabled={!Object.keys(changes).length || reason.trim().length < 3 || submit.isPending}
          >
            Send request
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}

const words = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ') : '—');

function Details({ rows }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-500">{label}</dt>
          <dd className="break-words text-ink-900">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChangesList({ changes }) {
  return (
    <ul className="text-xs text-ink-600">
      {Object.entries(changes ?? {}).map(([k, v]) => (
        <li key={k}>
          <span className="text-ink-500">{PROFILE_FIELDS[k]?.label ?? k}:</span> {String(v)}
        </li>
      ))}
    </ul>
  );
}

/** Employee self-service: own profile (roadmap 8b), shift (SRS §8), profile changes (§7.2), device (§3.2). */
export function MyRequestsPage() {
  const [form, setForm] = useState(null);
  const current = useQuery({
    queryKey: ['me', 'shift-requests', 'current'],
    queryFn: () => apiFetch('/me/shift-requests/current'),
  });
  const shiftRequests = useQuery({
    queryKey: ['me', 'shift-requests', 'list'],
    queryFn: () => apiFetch('/me/shift-requests'),
  });
  const profileRequests = useQuery({
    queryKey: ['me', 'profile-requests'],
    queryFn: () => apiFetch('/me/profile-requests'),
  });
  const device = useQuery({ queryKey: ['me', 'device'], queryFn: () => apiFetch('/me/device') });
  const profile = useQuery({ queryKey: ['me', 'profile'], queryFn: () => apiFetch('/me/profile') });
  const p = profile.data;
  const shift = current.data?.currentShift;

  return (
    <>
      <PageHeader
        title="My profile & shifts"
        description="Your details, shift, change requests and device"
      />
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="Personal & contact"
            actions={
              p &&
              form !== 'profile' && (
                <Button size="sm" onClick={() => setForm('profile')}>
                  Request change
                </Button>
              )
            }
          >
            {profile.isPending && <Spinner />}
            <ErrorMessage error={profile.error} />
            {p && form === 'profile' && (
              <div className="mb-4 rounded-xl bg-sunk p-3">
                <ProfileRequestForm initial={p} onDone={() => setForm(null)} />
              </div>
            )}
            {p && form !== 'profile' && (
              <Details
                rows={[
                  ['Full name', p.fullName],
                  ['Mobile (sign-in)', p.mobile],
                  ['Email', p.email],
                  ['Emergency contact', p.emergencyContactName],
                  ['Emergency phone', p.emergencyContactPhone],
                ]}
              />
            )}
            <h3 className="mb-1 mt-4 text-sm font-semibold text-ink-700">Your change requests</h3>
            <ErrorMessage error={profileRequests.error} />
            {profileRequests.data?.data.length === 0 && (
              <p className="text-sm text-ink-500">No profile requests yet.</p>
            )}
            <ul className="divide-y divide-ink-100 text-sm">
              {profileRequests.data?.data.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <span>
                    <ChangesList changes={r.changes} />
                    <span className="block text-xs text-ink-500">{r.reason}</span>
                    <DecisionLine r={r} />
                  </span>
                  <Badge tone={REQUEST_TONE[r.status]}>{r.status}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Work & employment">
            {profile.isPending && <Spinner />}
            {p && (
              <>
                <Details
                  rows={[
                    ['Employee ID', p.employeeNumber],
                    ['Branch', p.branch?.name],
                    ['Department', p.department?.name],
                    ['Designation', p.designation?.name],
                    ['Reporting manager', p.reportingManager?.name],
                    [
                      'Shift',
                      p.shift
                        ? `${p.shift.name} · ${hhmm(p.shift.startTime)}–${hhmm(p.shift.endTime)}`
                        : 'No shift assigned',
                    ],
                    [
                      'Weekly off',
                      p.weeklyOffDays?.length
                        ? p.weeklyOffDays.map((d) => DAYS[d]).join(', ')
                        : 'none',
                    ],
                    ['Employment type', words(p.employmentType)],
                    ['Status', words(p.employmentStatus)],
                    ['Joining date', fmtDate(p.joiningDate)],
                    ...(p.exitDate ? [['Exit date', fmtDate(p.exitDate)]] : []),
                  ]}
                />
                <p className="mt-3 text-xs text-ink-500">
                  HR manages work and employment details. Ask HR if something here is wrong.
                </p>
              </>
            )}
          </Card>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="My shift">
            {current.isPending && <Spinner />}
            <ErrorMessage error={current.error} />
            {current.data && (
              <div className="space-y-1 text-sm">
                <p className="text-lg font-semibold text-ink-900">
                  {shift
                    ? `${shift.name} · ${hhmm(shift.startTime)}–${hhmm(shift.endTime)}`
                    : 'No shift assigned'}
                </p>
                {shift?.breakMinutes > 0 && (
                  <p className="text-ink-600">Break: {shift.breakMinutes} minutes</p>
                )}
                <p className="text-ink-600">
                  Weekly off:{' '}
                  {current.data.weeklyOffDays?.length
                    ? current.data.weeklyOffDays.map((d) => DAYS[d]).join(', ')
                    : 'none'}
                </p>
              </div>
            )}
          </Card>
          <Card title="My device">
            {device.isPending && <Spinner />}
            <ErrorMessage error={device.error} />
            {device.data &&
              (device.data.registeredDevice ? (
                <div className="space-y-1 text-sm">
                  <p className="font-medium">
                    {device.data.registeredDevice.deviceLabel ?? 'Device'}
                  </p>
                  <p className="text-ink-600">
                    Registered {formatDateTime(device.data.registeredDevice.registeredAt)} · last
                    used {formatDateTime(device.data.registeredDevice.lastSeenAt)}
                  </p>
                  <p className="text-xs text-ink-500">
                    This is the device you last signed in with. You can be signed in on at most two
                    devices; signing in on a third signs out the oldest.
                  </p>
                </div>
              ) : (
                <p className="text-sm text-ink-500">
                  No device registered yet. The device you next sign in with becomes your registered
                  device.
                </p>
              ))}
          </Card>
        </div>

        <Card
          title="Shift change requests"
          actions={
            form !== 'shift' && (
              <Button size="sm" onClick={() => setForm('shift')}>
                Request a change
              </Button>
            )
          }
        >
          {form === 'shift' && (
            <div className="mb-4 rounded-xl bg-sunk p-3">
              <ShiftRequestForm currentShiftId={shift?.id} onDone={() => setForm(null)} />
            </div>
          )}
          <ErrorMessage error={shiftRequests.error} />
          {shiftRequests.data?.data.length === 0 && (
            <p className="text-sm text-ink-500">No shift requests yet.</p>
          )}
          <ul className="divide-y divide-ink-100 text-sm">
            {shiftRequests.data?.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{SHIFT_REQUEST_TYPES[r.requestType]}</span> ·{' '}
                  {shiftRequestSummary(r)}
                  <span className="block text-xs text-ink-500">{r.reason}</span>
                  <DecisionLine r={r} />
                </span>
                <Badge tone={REQUEST_TONE[r.status]}>{r.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function DecideButtons({ path, invalidate }) {
  const queryClient = useQueryClient();
  const [comment, setComment] = useState('');
  const decide = useMutation({
    mutationFn: (status) =>
      apiFetch(path, {
        method: 'POST',
        body: { status, ...(comment.trim() ? { decisionComment: comment.trim() } : {}) },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invalidate }),
  });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`cm-${path}`}>
        Comment
      </label>
      <Input
        id={`cm-${path}`}
        className="max-w-xs"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Comment (optional)"
        maxLength={1000}
      />
      <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate('approved')}>
        Approve
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={decide.isPending}
        onClick={() => decide.mutate('rejected')}
      >
        Reject
      </Button>
      <div className="w-full">
        <ErrorMessage error={decide.error} />
      </div>
    </div>
  );
}

/** "No pending shift change requests." for an empty queue. */
const emptyText = (status, what) => `No ${status === 'all' ? '' : `${status} `}${what}.`;

function StatusFilter({ id, value, onChange }) {
  return (
    <div className="mb-3 max-w-48">
      <Field label="Status" htmlFor={id}>
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="all">All</option>
        </Select>
      </Field>
    </div>
  );
}

function ShiftRequestsQueue({ canDecide }) {
  const [status, setStatus] = useState('pending');
  const list = useQuery({
    queryKey: ['shift-requests', status],
    queryFn: () => apiFetch(`/shift-requests?status=${status}&limit=200`),
  });
  return (
    <Card title="Shift change requests">
      <StatusFilter id="sq-status" value={status} onChange={setStatus} />
      {list.isPending && <Spinner />}
      <ErrorMessage error={list.error} />
      {list.data?.data.length === 0 && (
        <p className="text-sm text-ink-500">{emptyText(status, 'shift change requests')}</p>
      )}
      <ul className="divide-y divide-ink-100 text-sm">
        {list.data?.data.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span>
                <span className="font-medium">{r.employee.fullName}</span>{' '}
                <span className="text-xs text-ink-500">
                  {r.employee.employeeNumber}
                  {r.employee.department && ` · ${r.employee.department}`}
                </span>
                <span className="block">
                  {SHIFT_REQUEST_TYPES[r.requestType]} · {shiftRequestSummary(r)}
                </span>
                <span className="block text-xs text-ink-500">
                  {r.reason} · sent {formatDateTime(r.createdAt)}
                </span>
                <DecisionLine r={r} />
              </span>
              <Badge tone={REQUEST_TONE[r.status]}>{r.status}</Badge>
            </div>
            {canDecide && r.status === 'pending' && (
              <DecideButtons
                path={`/shift-requests/${r.id}/decide`}
                invalidate={['shift-requests']}
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ProfileRequestsQueue({ canDecide }) {
  const [status, setStatus] = useState('pending');
  const list = useQuery({
    queryKey: ['profile-requests', status],
    queryFn: () => apiFetch(`/hr/profile-requests?status=${status}&limit=200`),
  });
  return (
    <Card title="Profile change requests">
      <StatusFilter id="pq-status" value={status} onChange={setStatus} />
      {list.isPending && <Spinner />}
      <ErrorMessage error={list.error} />
      {list.data?.data.length === 0 && (
        <p className="text-sm text-ink-500">{emptyText(status, 'profile change requests')}</p>
      )}
      <ul className="divide-y divide-ink-100 text-sm">
        {list.data?.data.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span>
                <span className="font-medium">{r.employee.fullName}</span>{' '}
                <span className="text-xs text-ink-500">{r.employee.employeeNumber}</span>
                <ChangesList changes={r.changes} />
                <span className="block text-xs text-ink-500">
                  {r.reason} · sent {formatDateTime(r.createdAt)}
                </span>
                {r.changes?.other && r.status === 'pending' && (
                  <span className="block text-xs text-warning-700">
                    &ldquo;Anything else&rdquo; is not applied automatically: update the employee
                    record by hand.
                  </span>
                )}
                <DecisionLine r={r} />
              </span>
              <Badge tone={REQUEST_TONE[r.status]}>{r.status}</Badge>
            </div>
            {canDecide && r.status === 'pending' && (
              <DecideButtons
                path={`/hr/profile-requests/${r.id}/decide`}
                invalidate={['profile-requests']}
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Approval queues for shift changes (managers, team leaders, HR) and profile changes (HR). */
export function RequestsAdminPage() {
  const auth = useAuth();
  const isManager = Boolean(auth.me.employee?.isManager);
  const seesShift = auth.can('shift_requests.read') || isManager;
  const seesProfile = auth.can('profile_requests.read');
  // One queue at a time (owner request 2026-12-14: no long scrolling).
  const tabs = [
    ...(seesShift ? [['shift', 'Shift changes']] : []),
    ...(seesProfile ? [['profile', 'Profile changes']] : []),
  ];
  const [tab, setTab] = useUrlTab(tabs);
  return (
    <>
      <PageHeader
        title="Change requests"
        description="Shift and profile changes waiting for a decision"
      />
      <TabBar tabs={tabs} current={tab} onSelect={setTab} label="Change request sections" />
      {tab === 'shift' && (
        <ShiftRequestsQueue canDecide={auth.can('shift_requests.manage') || isManager} />
      )}
      {tab === 'profile' && (
        <ProfileRequestsQueue canDecide={auth.can('profile_requests.manage')} />
      )}
    </>
  );
}

/** HR card on the employee page: the registered device and a reset (SRS §3.2). */
export function EmployeeDeviceCard({ employeeId, canReset }) {
  const queryClient = useQueryClient();
  const device = useQuery({
    queryKey: ['employee', employeeId, 'device'],
    queryFn: () => apiFetch(`/hr/employees/${employeeId}/device`),
  });
  const reset = useMutation({
    mutationFn: () => apiFetch(`/hr/employees/${employeeId}/reset-device`, { method: 'POST' }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['employee', employeeId, 'device'] }),
  });
  const d = device.data?.device;
  return (
    <Card title="Registered device">
      {device.isPending && <Spinner />}
      <ErrorMessage error={device.error || reset.error} />
      {device.data && !d && (
        <p className="text-sm text-ink-500">
          No device registered. The next device the employee signs in with is registered.
        </p>
      )}
      {d && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>
            <span className="font-medium">{d.deviceLabel ?? 'Device'}</span>
            <span className="block text-xs text-ink-500">
              Registered {formatDateTime(d.registeredAt)} · last used {formatDateTime(d.lastSeenAt)}
            </span>
          </span>
          {canReset && (
            <Button
              size="sm"
              variant="danger"
              disabled={reset.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    'Reset the device? Only do this after confirming the employee’s identity.',
                  )
                ) {
                  reset.mutate();
                }
              }}
            >
              Reset device
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
