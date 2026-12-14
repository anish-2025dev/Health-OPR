import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, plural } from '@/lib/format';
import { useAuth } from '@/features/auth/auth-context';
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
import { fmtDate } from '@/features/attendance/format';
import { PRIORITY_TONE, TASK_STATUS, daysLeft, localToday } from './format';

const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const OPEN = ['pending', 'in_progress', 'on_hold'];

function DeadlineText({ task }) {
  if (!task.deadline) return <span className="text-ink-400">No deadline</span>;
  const d = daysLeft(task.deadline);
  const open = OPEN.includes(task.status);
  let note = '';
  if (open && task.isOverdue) note = ` · overdue by ${-d} day${-d === 1 ? '' : 's'}`;
  else if (open && d === 0) note = ' · due today';
  else if (open && d === 1) note = ' · due tomorrow';
  else if (open && d > 1 && d <= 3) note = ` · in ${d} days`;
  return (
    <span className={task.isOverdue ? 'font-medium text-danger-700' : 'text-ink-600'}>
      Due {fmtDate(task.deadline)}
      {note}
    </span>
  );
}

function StatTiles({ summary }) {
  const tiles = [
    ['Pending', summary.pending],
    ['In progress', summary.inProgress],
    ['On hold', summary.onHold],
    ['In review', summary.inReview ?? 0],
    ['Completed', summary.completed],
    ['Cancelled', summary.cancelled ?? 0],
    ['Overdue', summary.overdue, summary.overdue > 0],
  ];
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-3">
      {tiles.map(([label, value, alert]) => (
        <div key={label} className="tile lift p-4">
          <p className="text-xs text-ink-500">{label}</p>
          <p className={`mt-1 text-2xl font-bold ${alert ? 'text-danger-700' : 'text-ink-900'}`}>
            {value}
          </p>
        </div>
      ))}
    </div>
  );
}

/** Comments thread for one task. `commentPath` differs for the assignee and for managers. */
function TaskThread({ taskId, commentPath }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const detail = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => apiFetch(`/tasks/${taskId}`),
  });
  const add = useMutation({
    mutationFn: () => apiFetch(commentPath, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setBody('');
      queryClient.invalidateQueries({ queryKey: ['task', taskId] });
    },
  });
  if (detail.isPending) return <Spinner />;
  if (detail.error) return <ErrorMessage error={detail.error} />;
  const t = detail.data;
  return (
    <div className="space-y-3">
      {t.description && <p className="whitespace-pre-line text-sm text-ink-700">{t.description}</p>}
      {t.completionNotes && (
        <p className="text-sm text-ink-700">
          <span className="font-medium">Completion notes:</span> {t.completionNotes}
        </p>
      )}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Updates</p>
        {t.comments.length === 0 && <p className="text-sm text-ink-500">No updates yet.</p>}
        <ul className="mt-1 space-y-1 text-sm">
          {t.comments.map((c) => (
            <li key={c.id}>
              <span className="font-medium">{c.author.name ?? 'Someone'}</span>{' '}
              <span className="text-xs text-ink-400">{formatDateTime(c.createdAt)}</span>
              <p className="whitespace-pre-line text-ink-700">{c.body}</p>
            </li>
          ))}
        </ul>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <label htmlFor={`c-${taskId}`} className="sr-only">
          Add an update
        </label>
        <Input
          id={`c-${taskId}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Add an update…"
          maxLength={2000}
        />
        <Button type="submit" size="sm" disabled={!body.trim() || add.isPending}>
          Post
        </Button>
      </form>
      <ErrorMessage error={add.error} />
    </div>
  );
}

function MyTaskRow({ task }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [notes, setNotes] = useState('');
  const setStatus = useMutation({
    mutationFn: (body) => apiFetch(`/me/tasks/${task.id}/status`, { method: 'PATCH', body }),
    onSuccess: () => {
      setCompleting(false);
      queryClient.invalidateQueries({ queryKey: ['me', 'tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', task.id] });
    },
  });
  const isOpen = OPEN.includes(task.status);

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span className="font-medium text-ink-900">{task.title}</span>
          <span className="block text-xs">
            <DeadlineText task={task} />
            {task.assignedBy && (
              <span className="text-ink-500"> · from {task.assignedBy.fullName}</span>
            )}
          </span>
        </button>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={PRIORITY_TONE[task.priority]}>{task.priority}</Badge>
          <Badge tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Badge>
        </span>
      </div>
      {isOpen && (
        <div className="mt-2 flex flex-wrap gap-2">
          {task.status !== 'in_progress' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ status: 'in_progress' })}
            >
              {task.status === 'on_hold' ? 'Resume' : 'Start'}
            </Button>
          )}
          {task.status === 'in_progress' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ status: 'on_hold' })}
            >
              Put on hold
            </Button>
          )}
          <Button size="sm" onClick={() => setCompleting(!completing)}>
            {task.requiresReview ? 'Send for review' : 'Mark completed'}
          </Button>
        </div>
      )}
      {task.status === 'in_review' && (
        <p className="mt-2 text-xs text-warning-800">
          Sent for review. You will be told when it is checked.
        </p>
      )}
      {task.review?.comment && task.status === 'in_progress' && (
        <p className="mt-2 text-xs text-danger-700">Returned: {task.review.comment}</p>
      )}
      {task.status === 'completed' && !task.requiresReview && (
        <div className="mt-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={setStatus.isPending}
            onClick={() => setStatus.mutate({ status: 'in_progress' })}
          >
            Reopen
          </Button>
        </div>
      )}
      {completing && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setStatus.mutate({
              status: 'completed',
              ...(notes.trim() ? { completionNotes: notes.trim() } : {}),
            });
          }}
        >
          <div className="min-w-64 flex-1">
            <Field label="Completion notes (optional)" htmlFor={`n-${task.id}`}>
              <Input
                id={`n-${task.id}`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
              />
            </Field>
          </div>
          <Button type="submit" disabled={setStatus.isPending}>
            Confirm
          </Button>
        </form>
      )}
      <ErrorMessage error={setStatus.error} />
      {open && (
        <div className="mt-3 rounded-xl bg-sunk p-3">
          <TaskThread taskId={task.id} commentPath={`/me/tasks/${task.id}/comments`} />
        </div>
      )}
    </li>
  );
}

const MY_FILTERS = {
  active: {
    label: 'To do',
    test: (t) => OPEN.includes(t.status),
    empty: 'No tasks to do. New tasks from your manager appear here.',
  },
  overdue: { label: 'Overdue', test: (t) => t.isOverdue, empty: 'No overdue tasks.' },
  completed: {
    label: 'Completed',
    test: (t) => t.status === 'completed',
    empty: 'No completed tasks yet.',
  },
  all: {
    label: 'All',
    test: () => true,
    empty: 'No tasks assigned to you yet. New tasks from your manager appear here.',
  },
};

/** Employee task dashboard (SRS §4.2, §4.3). */
export function MyTasksPage() {
  const [filter, setFilter] = useState('active');
  const tasks = useQuery({ queryKey: ['me', 'tasks'], queryFn: () => apiFetch('/me/tasks') });

  const list = (tasks.data?.data ?? []).filter(MY_FILTERS[filter].test);
  // Open tasks with the nearest deadline first, then the newest.
  list.sort((a, b) => {
    const ad = OPEN.includes(a.status) && a.deadline ? a.deadline : '9999-12-31';
    const bd = OPEN.includes(b.status) && b.deadline ? b.deadline : '9999-12-31';
    return ad === bd ? b.createdAt.localeCompare(a.createdAt) : ad.localeCompare(bd);
  });
  const upcoming = (tasks.data?.data ?? []).filter((t) => {
    const d = daysLeft(t.deadline);
    return OPEN.includes(t.status) && d !== null && d >= 0 && d <= 3;
  });

  return (
    <>
      <PageHeader title="My tasks" description="Work assigned to you, with deadlines" />
      <div className="space-y-6">
        {tasks.isPending && <Spinner />}
        <ErrorMessage error={tasks.error} />
        {tasks.data && <StatTiles summary={tasks.data.summary} />}
        {upcoming.length > 0 && (
          <Alert tone="amber">
            {plural(upcoming.length, 'task')} due in the next 3 days:{' '}
            {upcoming.map((t) => t.title).join(', ')}
          </Alert>
        )}
        <Card
          title="Tasks"
          actions={
            <div className="flex gap-1" role="group" aria-label="Filter tasks">
              {Object.entries(MY_FILTERS).map(([key, f]) => (
                <Button
                  key={key}
                  size="sm"
                  variant={filter === key ? 'primary' : 'ghost'}
                  className="whitespace-nowrap"
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                >
                  {f.label}
                </Button>
              ))}
            </div>
          }
        >
          {tasks.data && list.length === 0 && (
            <p className="text-sm text-ink-500">{MY_FILTERS[filter].empty}</p>
          )}
          <ul className="divide-y divide-ink-100">
            {list.map((t) => (
              <MyTaskRow key={t.id} task={t} />
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

/** People the caller may assign tasks to: everyone (HR) or their direct reports (managers). */
function useAssignees() {
  const auth = useAuth();
  const orgWide = auth.can('employees.read');
  return useQuery({
    queryKey: ['task-assignees', orgWide],
    queryFn: async () => {
      if (orgWide) {
        const res = await apiFetch('/hr/employees?status=working&limit=200');
        return res.data.map((e) => ({ id: e.id, label: `${e.fullName} (${e.employeeNumber})` }));
      }
      const res = await apiFetch('/attendance/team');
      return res.data.map(({ employee: e }) => ({
        id: e.id,
        label: `${e.fullName} (${e.employeeNumber})`,
      }));
    },
  });
}

const EMPTY_TASK = {
  title: '',
  description: '',
  assignedToEmployeeId: '',
  priority: 'medium',
  startDate: '',
  deadline: '',
  requiresReview: false,
};

function CreateTaskForm({ assignees, onDone }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY_TASK);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const create = useMutation({
    mutationFn: () => {
      const body = { title: form.title.trim(), priority: form.priority };
      if (form.description.trim()) body.description = form.description.trim();
      if (form.assignedToEmployeeId) body.assignedToEmployeeId = form.assignedToEmployeeId;
      if (form.startDate) body.startDate = form.startDate;
      if (form.deadline) body.deadline = form.deadline;
      if (form.requiresReview) body.requiresReview = true;
      return apiFetch('/tasks', { method: 'POST', body });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      onDone();
    },
  });
  const badDates = form.startDate && form.deadline && form.deadline < form.startDate;

  return (
    <Card title="Assign a task">
      <form
        className="grid gap-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="sm:col-span-4">
          <Field label="Title" htmlFor="tk-title">
            <Input id="tk-title" value={form.title} onChange={set('title')} maxLength={200} />
          </Field>
        </div>
        <div className="sm:col-span-4">
          <Field label="Description and instructions" htmlFor="tk-desc">
            <textarea
              id="tk-desc"
              className="w-full rounded-lg border border-ink-300 px-3 py-2 text-sm"
              rows={3}
              value={form.description}
              onChange={set('description')}
              maxLength={4000}
            />
          </Field>
        </div>
        <Field label="Assign to" htmlFor="tk-to">
          <Select
            id="tk-to"
            value={form.assignedToEmployeeId}
            onChange={set('assignedToEmployeeId')}
          >
            <option value="">Choose…</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="tk-pri">
          <Select id="tk-pri" value={form.priority} onChange={set('priority')}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p[0].toUpperCase() + p.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start date" htmlFor="tk-start">
          {/* Not before today (the API refuses earlier dates too). */}
          <Input
            id="tk-start"
            type="date"
            value={form.startDate}
            min={localToday()}
            onChange={set('startDate')}
          />
        </Field>
        <Field label="Deadline" htmlFor="tk-deadline">
          <Input
            id="tk-deadline"
            type="date"
            value={form.deadline}
            min={form.startDate || localToday()}
            onChange={set('deadline')}
          />
        </Field>
        <div className="space-y-2 sm:col-span-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.requiresReview}
              onChange={(e) => setForm({ ...form, requiresReview: e.target.checked })}
            />
            Needs my review when done
          </label>
          {badDates && <Alert tone="amber">The deadline is before the start date.</Alert>}
          <ErrorMessage error={create.error} />
          <div className="flex gap-2">
            <Button
              type="submit"
              disabled={
                create.isPending ||
                form.title.trim().length < 2 ||
                !form.assignedToEmployeeId ||
                badDates
              }
            >
              Assign task
            </Button>
            <Button variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function ManageTaskRow({ task, assignees }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task', task.id] });
  };
  const update = useMutation({
    mutationFn: (body) => apiFetch(`/tasks/${task.id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      setEdit(null);
      refresh();
    },
  });
  const archive = useMutation({
    mutationFn: () => apiFetch(`/tasks/${task.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const [returnNote, setReturnNote] = useState('');
  const review = useMutation({
    mutationFn: (body) => apiFetch(`/tasks/${task.id}/review`, { method: 'POST', body }),
    onSuccess: () => {
      setReturnNote('');
      refresh();
    },
  });

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span className="font-medium text-ink-900">{task.title}</span>
          <span className="block text-xs text-ink-500">
            {task.assignedTo ? task.assignedTo.fullName : 'Unassigned'}
            {task.department && ` · ${task.department.name}`} · <DeadlineText task={task} />
          </span>
        </button>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={PRIORITY_TONE[task.priority]}>{task.priority}</Badge>
          <Badge tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Badge>
        </span>
      </div>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl bg-sunk p-3">
          {task.status === 'in_review' && (
            <div className="space-y-2 rounded-lg border border-warning-200 bg-warning-50 p-3 text-sm">
              <p>
                Marked done{task.completionNotes ? `: ${task.completionNotes}` : ''}. Approve it or
                send it back.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Button
                  size="sm"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ decision: 'approve' })}
                >
                  Approve
                </Button>
                <Input
                  aria-label="What still needs doing"
                  placeholder="What still needs doing"
                  value={returnNote}
                  onChange={(e) => setReturnNote(e.target.value)}
                  className="max-w-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={review.isPending || returnNote.trim().length < 3}
                  onClick={() => review.mutate({ decision: 'return', comment: returnNote.trim() })}
                >
                  Send back
                </Button>
              </div>
              <ErrorMessage error={review.error} />
            </div>
          )}
          {edit ? (
            <form
              className="grid gap-3 sm:grid-cols-4"
              onSubmit={(e) => {
                e.preventDefault();
                update.mutate({
                  priority: edit.priority,
                  status: edit.status,
                  deadline: edit.deadline || null,
                  ...(edit.assignedToEmployeeId !== (task.assignedTo?.id ?? '')
                    ? { assignedToEmployeeId: edit.assignedToEmployeeId || null }
                    : {}),
                });
              }}
            >
              <Field label="Assigned to" htmlFor={`e-to-${task.id}`}>
                <Select
                  id={`e-to-${task.id}`}
                  value={edit.assignedToEmployeeId}
                  onChange={(e) => setEdit({ ...edit, assignedToEmployeeId: e.target.value })}
                >
                  <option value="">Unassigned</option>
                  {task.assignedTo && !assignees.some((a) => a.id === task.assignedTo.id) && (
                    <option value={task.assignedTo.id}>{task.assignedTo.fullName}</option>
                  )}
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Priority" htmlFor={`e-pri-${task.id}`}>
                <Select
                  id={`e-pri-${task.id}`}
                  value={edit.priority}
                  onChange={(e) => setEdit({ ...edit, priority: e.target.value })}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Status" htmlFor={`e-st-${task.id}`}>
                <Select
                  id={`e-st-${task.id}`}
                  value={edit.status}
                  onChange={(e) => setEdit({ ...edit, status: e.target.value })}
                >
                  {Object.entries(TASK_STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Deadline" htmlFor={`e-dl-${task.id}`}>
                <Input
                  id={`e-dl-${task.id}`}
                  type="date"
                  value={edit.deadline}
                  min={localToday()}
                  onChange={(e) => setEdit({ ...edit, deadline: e.target.value })}
                />
              </Field>
              <div className="flex gap-2 sm:col-span-4">
                <Button type="submit" size="sm" disabled={update.isPending}>
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap gap-2 text-xs text-ink-500">
              <span>
                Assigned by {task.assignedBy?.fullName ?? '—'} on {formatDateTime(task.createdAt)}
              </span>
              {task.startDate && <span>· starts {fmtDate(task.startDate)}</span>}
              {task.completedAt && <span>· completed {formatDateTime(task.completedAt)}</span>}
              <span className="ml-auto flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setEdit({
                      priority: task.priority,
                      status: task.status,
                      deadline: task.deadline ?? '',
                      assignedToEmployeeId: task.assignedTo?.id ?? '',
                    })
                  }
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={archive.isPending}
                  onClick={() => {
                    if (window.confirm('Archive this task? It will disappear from all lists.')) {
                      archive.mutate();
                    }
                  }}
                >
                  Archive
                </Button>
              </span>
            </div>
          )}
          <ErrorMessage error={update.error || archive.error} />
          <TaskThread taskId={task.id} commentPath={`/tasks/${task.id}/comments`} />
        </div>
      )}
    </li>
  );
}

/** Task assignment and monitoring for team leaders, managers and HR (SRS §4.1, §4.4). */
export function TasksPage() {
  const [creating, setCreating] = useState(false);
  const [filters, setFilters] = useState({
    status: 'all',
    priority: 'all',
    assignedToEmployeeId: '',
    overdue: '',
    q: '',
  });
  const assignees = useAssignees();
  const params = new URLSearchParams({ limit: '200' });
  if (filters.status !== 'all') params.set('status', filters.status);
  if (filters.priority !== 'all') params.set('priority', filters.priority);
  if (filters.assignedToEmployeeId)
    params.set('assignedToEmployeeId', filters.assignedToEmployeeId);
  if (filters.overdue) params.set('overdue', 'true');
  if (filters.q.trim()) params.set('q', filters.q.trim());

  const tasks = useQuery({
    queryKey: ['tasks', 'list', params.toString()],
    queryFn: () => apiFetch(`/tasks?${params}`),
  });
  const stats = useQuery({
    queryKey: ['tasks', 'analytics'],
    queryFn: () => apiFetch('/tasks/analytics'),
  });
  const set = (k) => (e) =>
    setFilters({
      ...filters,
      [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
    });

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Assign work, set deadlines and follow progress"
        actions={!creating && <Button onClick={() => setCreating(true)}>Assign a task</Button>}
      />
      <div className="space-y-6">
        <ErrorMessage error={stats.error} />
        {stats.data && <StatTiles summary={stats.data.summary} />}
        {creating && (
          <CreateTaskForm assignees={assignees.data ?? []} onDone={() => setCreating(false)} />
        )}

        <Card title={`Tasks${tasks.data ? ` (${tasks.data.total})` : ''}`}>
          <div className="mb-3 grid gap-3 sm:grid-cols-5">
            <Field label="Search" htmlFor="tf-q">
              <Input id="tf-q" value={filters.q} onChange={set('q')} placeholder="Title or text" />
            </Field>
            <Field label="Status" htmlFor="tf-status">
              <Select id="tf-status" value={filters.status} onChange={set('status')}>
                <option value="all">All</option>
                {Object.entries(TASK_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="tf-pri">
              <Select id="tf-pri" value={filters.priority} onChange={set('priority')}>
                <option value="all">All</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Employee" htmlFor="tf-emp">
              <Select
                id="tf-emp"
                value={filters.assignedToEmployeeId}
                onChange={set('assignedToEmployeeId')}
              >
                <option value="">Everyone</option>
                {(assignees.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-end gap-2 pb-2 text-sm text-ink-700">
              <input
                type="checkbox"
                checked={Boolean(filters.overdue)}
                onChange={(e) =>
                  setFilters({ ...filters, overdue: e.target.checked ? 'true' : '' })
                }
              />
              Overdue only
            </label>
          </div>
          {tasks.isPending && <Spinner />}
          <ErrorMessage error={tasks.error} />
          {tasks.data?.data.length === 0 && <p className="text-sm text-ink-500">No tasks.</p>}
          <ul className="divide-y divide-ink-100">
            {tasks.data?.data.map((t) => (
              <ManageTaskRow key={t.id} task={t} assignees={assignees.data ?? []} />
            ))}
          </ul>
        </Card>

        {stats.data?.workloads.length > 0 && (
          <Card title="Workload by employee">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-500">
                    <th className="py-1 pr-3 font-medium">Employee</th>
                    <th className="py-1 pr-3 text-right font-medium">Total</th>
                    <th className="py-1 pr-3 text-right font-medium">Pending</th>
                    <th className="py-1 pr-3 text-right font-medium">In progress</th>
                    <th className="py-1 pr-3 text-right font-medium">Completed</th>
                    <th className="py-1 text-right font-medium">Overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {stats.data.workloads.map((w) => (
                    <tr key={w.employeeId ?? 'none'}>
                      <td className="py-1.5 pr-3">{w.employeeName}</td>
                      <td className="py-1.5 pr-3 text-right">{w.total}</td>
                      <td className="py-1.5 pr-3 text-right">{w.pending}</td>
                      <td className="py-1.5 pr-3 text-right">{w.inProgress}</td>
                      <td className="py-1.5 pr-3 text-right">{w.completed}</td>
                      <td
                        className={`py-1.5 text-right ${w.overdue ? 'font-medium text-danger-700' : ''}`}
                      >
                        {w.overdue}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
