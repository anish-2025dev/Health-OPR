import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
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
import { CATEGORY, when } from './shared';
import { plural } from '@/lib/format';

// ------------------------------------------------------------------ compose + sent (HR, payroll, managers)
export function MessagesPage() {
  const qc = useQueryClient();
  const options = useQuery({
    queryKey: ['message-options'],
    queryFn: () => apiFetch('/messages/options'),
  });
  const sent = useQuery({ queryKey: ['messages-sent'], queryFn: () => apiFetch('/messages/sent') });
  const o = options.data;
  const [form, setForm] = useState({
    category: '',
    title: '',
    body: '',
    audienceType: '',
    employeeId: '',
    departmentId: '',
    branchId: '',
    smsAlert: false,
    priority: 'normal',
  });
  const [q, setQ] = useState('');
  const people = useQuery({
    queryKey: ['message-people', q],
    queryFn: () => apiFetch(`/hr/employees?status=working&limit=20&q=${encodeURIComponent(q)}`),
    enabled: Boolean(o?.wide) && q.trim().length >= 2,
  });
  const category = form.category || o?.categories[0] || '';
  const audienceType =
    form.audienceType ||
    (o?.wide
      ? 'all'
      : o?.team.length
        ? 'team'
        : o?.departments.length
          ? 'department'
          : 'employees');
  const set = (k) => (e) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const send = useMutation({
    mutationFn: () => {
      const audience =
        audienceType === 'employees'
          ? { type: 'employees', employeeIds: [form.employeeId] }
          : audienceType === 'department'
            ? { type: 'department', departmentId: form.departmentId || o.departments[0]?.id }
            : audienceType === 'branch'
              ? { type: 'branch', branchId: form.branchId || o.branches[0]?.id }
              : { type: audienceType };
      return apiFetch('/messages', {
        method: 'POST',
        body: {
          category,
          title: form.title,
          body: form.body,
          audience,
          smsAlert: form.smsAlert,
          priority: form.priority,
        },
      });
    },
    onSuccess: () => {
      setForm((f) => ({ ...f, title: '', body: '', employeeId: '', smsAlert: false }));
      qc.invalidateQueries({ queryKey: ['messages-sent'] });
    },
  });

  return (
    <>
      <PageHeader
        title="Messages to employees"
        description="Payroll, performance, leave and general messages. Employees read them in the app under My messages."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="New message">
          {options.isPending && <Spinner />}
          <ErrorMessage error={options.error || send.error} />
          {send.isSuccess && (
            <Alert tone="green">Sent to {plural(send.data.recipients, 'employee')}.</Alert>
          )}
          {o && (
            <form
              className="mt-2 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                send.mutate();
              }}
            >
              <Field label="Type" htmlFor="mc">
                <Select id="mc" value={category} onChange={set('category')}>
                  {o.categories.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY[c][0]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="To" htmlFor="ma">
                <Select id="ma" value={audienceType} onChange={set('audienceType')}>
                  {o.wide && <option value="all">All employees</option>}
                  {o.team.length > 0 && <option value="team">My team ({o.team.length})</option>}
                  <option value="employees">One employee</option>
                  {o.departments.length > 0 && (
                    <option value="department">
                      {o.wide ? 'A department' : `My department (${o.departments[0].name})`}
                    </option>
                  )}
                  {o.wide && <option value="branch">A branch</option>}
                </Select>
              </Field>
              {audienceType === 'employees' && !o.wide && (
                <Select
                  aria-label="Team member"
                  required
                  value={form.employeeId}
                  onChange={set('employeeId')}
                >
                  <option value="">Choose…</option>
                  {(o.people ?? o.team).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeNumber})
                    </option>
                  ))}
                </Select>
              )}
              {audienceType === 'employees' && o.wide && (
                <div>
                  <Input
                    aria-label="Find employee"
                    placeholder="Type a name or employee ID"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                  <Select
                    aria-label="Employee"
                    className="mt-1"
                    required
                    value={form.employeeId}
                    onChange={set('employeeId')}
                  >
                    <option value="">Choose…</option>
                    {people.data?.data.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.employeeNumber})
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              {audienceType === 'department' && (
                <Select
                  aria-label="Department"
                  value={form.departmentId}
                  onChange={set('departmentId')}
                >
                  {o.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
              {audienceType === 'branch' && (
                <Select aria-label="Branch" value={form.branchId} onChange={set('branchId')}>
                  {o.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              )}
              <Field label="Title" htmlFor="mt">
                <Input
                  id="mt"
                  required
                  minLength={3}
                  maxLength={150}
                  value={form.title}
                  onChange={set('title')}
                />
              </Field>
              <Field label="Message" htmlFor="mb">
                <textarea
                  id="mb"
                  required
                  maxLength={4000}
                  rows={5}
                  className="block w-full rounded-lg border border-ink-300 px-3 py-2 text-sm"
                  value={form.body}
                  onChange={set('body')}
                />
              </Field>
              <Field label="Priority" htmlFor="mp">
                <Select id="mp" value={form.priority} onChange={set('priority')}>
                  <option value="normal">Normal</option>
                  <option value="important">Important (shown first and highlighted)</option>
                </Select>
              </Field>
              {o.smsAlertAvailable && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.smsAlert} onChange={set('smsAlert')} />
                  Also send an SMS saying a new message is waiting (the text stays in the app)
                </label>
              )}
              <Button type="submit" disabled={send.isPending}>
                Send
              </Button>
            </form>
          )}
        </Card>
        <Card title="Sent">
          {sent.isPending && <Spinner />}
          <ErrorMessage error={sent.error} />
          {sent.data?.data.length === 0 && (
            <p className="text-sm text-ink-500">Nothing sent yet.</p>
          )}
          <ul className="divide-y divide-ink-100 text-sm">
            {sent.data?.data.map((m) => (
              <li key={m.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{m.title}</span>
                  <Badge tone={CATEGORY[m.category][1]}>{CATEGORY[m.category][0]}</Badge>
                </div>
                <p className="text-xs text-ink-500">
                  {m.priority === 'important' && <Badge tone="red">Important</Badge>}{' '}
                  {when(m.createdAt)} · {m.sender} → {m.audience} · read by {m.read}/{m.recipients}
                  {m.smsAlert ? ' · SMS alert' : ''}
                </p>
                <ReadBy messageId={m.id} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

/** Who has read a sent message (and the SMS alert state), loaded when opened. */
export function ReadBy({ messageId }) {
  const [open, setOpen] = useState(false);
  const list = useQuery({
    queryKey: ['messages', 'recipients', messageId],
    queryFn: () => apiFetch(`/messages/sent/${messageId}/recipients`),
    enabled: open,
  });
  return (
    <div className="mt-1 text-xs">
      <button type="button" className="text-brand-700 underline" onClick={() => setOpen(!open)}>
        {open ? 'Hide who has read it' : 'Who has read it'}
      </button>
      {open && list.isPending && <Spinner />}
      <ErrorMessage error={list.error} />
      {open && list.data && (
        <ul className="mt-1 grid gap-1 sm:grid-cols-2">
          {list.data.data.map((r) => (
            <li key={r.employee.id} className="flex justify-between gap-2">
              <span>{r.employee.fullName}</span>
              <span className={r.readAt ? 'text-success-700' : 'text-ink-500'}>
                {r.readAt ? `read ${when(r.readAt)}` : 'not read yet'}
                {r.smsStatus === 'failed' ? ' · SMS failed' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ employee inbox
export function MyMessagesPage() {
  const qc = useQueryClient();
  const inbox = useQuery({ queryKey: ['my-messages'], queryFn: () => apiFetch('/me/messages') });
  const [open, setOpen] = useState(null);
  const read = useMutation({
    mutationFn: (id) => apiFetch(`/me/messages/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-messages'] }),
  });
  const readAll = useMutation({
    mutationFn: () => apiFetch('/me/messages/read-all', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-messages'] }),
  });
  return (
    <>
      <PageHeader
        title="My messages"
        description="Messages from HR, payroll and your manager."
        actions={
          inbox.data?.unread > 0 && (
            <Button variant="secondary" size="sm" onClick={() => readAll.mutate()}>
              Mark all as read
            </Button>
          )
        }
      />
      <Card>
        {inbox.isPending && <Spinner />}
        <ErrorMessage error={inbox.error} />
        {inbox.data?.data.length === 0 && <p className="text-sm text-ink-500">No messages yet.</p>}
        <ul className="divide-y divide-ink-100">
          {inbox.data?.data.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="w-full py-3 text-left"
                onClick={() => {
                  setOpen(open === m.id ? null : m.id);
                  if (!m.readAt) read.mutate(m.id);
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm ${m.readAt ? 'text-ink-700' : 'font-semibold text-ink-900'}`}
                  >
                    {!m.readAt && (
                      <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-600" />
                    )}
                    {m.title}
                  </span>
                  <span className="flex gap-1">
                    {m.priority === 'important' && <Badge tone="red">Important</Badge>}
                    <Badge tone={CATEGORY[m.category][1]}>{CATEGORY[m.category][0]}</Badge>
                  </span>
                </div>
                <p className="text-xs text-ink-500">
                  {m.sender} · {when(m.createdAt)}
                </p>
                {open === m.id && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-ink-700">{m.body}</p>
                )}
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
