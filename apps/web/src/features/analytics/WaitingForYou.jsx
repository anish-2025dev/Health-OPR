/*
 * "Waiting for you" on the owner board: every decision waiting for this person, from the same
 * endpoints as the approval inbox. Leave and attendance corrections are decided here (Approve ticks
 * and confirms in a toast; Details opens a drawer with Reject). No Undo is offered: the API has no
 * way to take back an approval (cancelling approved leave is a different action), so the toast says
 * where to reverse it instead. Loans/claims need an amount and months, and payroll approval is final,
 * so those open their own page to review.
 */
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { approvalSources } from '@/app/navigation';
import { Badge, Button, Card, ErrorMessage, Field, Skeleton } from '@/components/ui';
import { CheckTick, Drawer, Toast } from '@/components/overlays';
import { inrPaise } from '@/lib/money';

const list = (body) => (Array.isArray(body?.data) ? body.data : []);
const day = (iso) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
      })
    : '';
/** The day a request was made (a UTC timestamp), in the organization's time zone. */
const askedOn = (ts, timeZone) =>
  ts
    ? `Asked ${new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone })}`
    : null;

/** "Asks to set check-out to 17:30 on 28 Nov; check-in stays as it is" (a missing time is kept). */
function correctionSentence(r) {
  const times = [
    r.checkIn && `check-in to ${r.checkIn}`,
    r.checkOut && `check-out to ${r.checkOut}`,
  ].filter(Boolean);
  const status = r.status && `mark the day as ${r.status.replaceAll('_', ' ')}`;
  const asks = [times.length && `set ${times.join(' and ')}`, status].filter(Boolean).join(' and ');
  const kept = times.length === 1 ? `; ${r.checkIn ? 'check-out' : 'check-in'} stays as it is` : '';
  return `Asks to ${asks || 'confirm the day'} on ${day(r.date)}${kept}`;
}

/** Rows shown here; the rest are in the approval inbox. */
// Three on the dashboard; the rest are counted by type (review 2026-12-15: eight full rows
// made the dashboard 6 phone screens long).
const SHOWN = 3;
const CLAIM = { loan: 'Loan', advance: 'Salary advance', claim: 'Claim' };

/** One row per item, in a single shape: who, what, when, and how it is decided. */
function rowsOf(key, body, timeZone) {
  const items = list(body);
  if (key === 'leave')
    return items
      .filter((r) => r.canDecide)
      .map((r) => ({
        key: `leave-${r.id}`,
        kind: 'leave',
        id: r.id,
        type: 'Leave',
        who: r.employee?.fullName ?? '—',
        what: `${r.leaveType?.name ?? 'Leave'} · ${r.days} ${Number(r.days) === 1 ? 'day' : 'days'}`,
        when:
          r.startDate === r.endDate ? day(r.startDate) : `${day(r.startDate)} – ${day(r.endDate)}`,
        detail: r.reason,
        asked: askedOn(r.createdAt, timeZone),
        step: r.approvalLevels > 1 ? `Step ${r.approvalLevel} of ${r.approvalLevels}` : null,
        balanceKey: `${r.employee?.id}:${r.leaveType?.id}`,
        extra:
          r.approvalLevels > 1 ? `Approval level ${r.approvalLevel} of ${r.approvalLevels}` : null,
      }));
  if (key === 'corrections')
    return items.map((r) => ({
      key: `corr-${r.id}`,
      kind: 'corrections',
      id: r.id,
      type: 'Attendance',
      who: r.employee?.fullName ?? '—',
      what: `Correction: in ${r.checkIn ?? '—'}, out ${r.checkOut ?? '—'}`,
      when: day(r.date),
      line: correctionSentence(r),
      detail: r.reason,
      asked: askedOn(r.createdAt, timeZone),
    }));
  if (key === 'claims')
    return items.map((r) => ({
      key: `claim-${r.id}`,
      kind: 'review',
      to: '/claims',
      type: CLAIM[r.claimType] ?? 'Claim',
      who: r.employee?.fullName ?? '—',
      what: `${inrPaise(r.requestedAmount)}${r.durationMonths ? ` over ${r.durationMonths} months` : ''}`,
      when: day(r.requestedDate ?? r.createdAt),
      detail: r.purpose,
      asked: askedOn(r.createdAt, timeZone),
    }));
  if (key === 'payroll')
    return items
      .filter((r) => r.status === 'calculated')
      .map((r) => ({
        key: `payroll-${r.id}`,
        kind: 'review',
        to: '/payroll',
        type: 'Payroll',
        who: r.branchName ?? 'All branches',
        what: `${r.period?.label ?? 'Payroll'} calculated`,
        when: day(r.period?.end),
        detail: 'Approving payroll is final; review the run before approving it.',
      }));
  return [];
}

const PATHS = {
  leave: (id, action) => `/leave/requests/${id}/${action}`,
  corrections: (id, action) => `/attendance/regularizations/${id}/${action}`,
};
const REVERSE = {
  leave: 'To take it back, cancel the leave from Leave.',
  corrections: 'To change it, correct the day from Attendance.',
};

export function WaitingForYou() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const sources = approvalSources(auth).filter((s) =>
    ['leave', 'corrections', 'claims', 'payroll'].includes(s.key),
  );
  const others = approvalSources(auth).filter(
    (s) => !['leave', 'corrections', 'claims', 'payroll'].includes(s.key),
  );
  const results = useQueries({
    queries: sources.map((s) => ({
      queryKey: ['approvals', s.key],
      queryFn: () => apiFetch(s.path),
      staleTime: 30_000,
    })),
  });
  const [done, setDone] = useState({}); // row key -> 'approved' | 'rejected'
  const [open, setOpen] = useState(null);
  const [comment, setComment] = useState('');
  const [toast, setToast] = useState('');
  const closeToast = useCallback(() => setToast(''), []);
  // Stable: the drawer refocuses itself whenever onClose changes.
  const closeDrawer = useCallback(() => setOpen(null), []);

  const decide = useMutation({
    mutationFn: ({ row, action, comment: c }) =>
      apiFetch(PATHS[row.kind](row.id, action), {
        method: 'POST',
        body: c ? { comment: c } : {},
      }),
    onSuccess: (_, { row, action }) => {
      setDone((d) => ({ ...d, [row.key]: action === 'approve' ? 'approved' : 'rejected' }));
      setToast(
        action === 'approve'
          ? `Approved: ${row.type.toLowerCase()} for ${row.who}. ${REVERSE[row.kind]}`
          : `Rejected: ${row.type.toLowerCase()} for ${row.who}.`,
      );
      setOpen(null);
      setComment('');
      queryClient.invalidateQueries({ queryKey: [row.kind === 'leave' ? 'leave' : 'attendance'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });

  const timeZone = auth.me.organization?.timezone ?? 'Asia/Kolkata';
  const lists = sources.map((s, i) => rowsOf(s.key, results[i].data, timeZone));
  const rows = lists.flat();
  // Days left after a leave request (the balance already counts pending requests).
  const hasLeave = rows.some((r) => r.kind === 'leave');
  const balances = useQuery({
    queryKey: ['leave', 'balances'],
    queryFn: () => apiFetch('/leave/balances'),
    enabled: hasLeave && auth.can('leave.read'),
    staleTime: 60_000,
  });
  const left = new Map(
    list(balances.data).flatMap((e) =>
      (e.balances ?? []).map((b) => [`${e.employee.id}:${b.type.id}`, b.available]),
    ),
  );
  const metaOf = (r) => {
    const n = r.balanceKey ? left.get(r.balanceKey) : undefined;
    const balance =
      typeof n === 'number' ? `${n} ${n === 1 ? 'day' : 'days'} left after this` : null;
    return [r.asked, r.step, balance].filter(Boolean).join(' · ');
  };

  if (!sources.length && !others.length) return null;
  const loading = results.some((r) => r.isPending);
  // A few of each kind first (round robin), so loans and payroll are not hidden behind leave.
  const shown = [];
  for (let k = 0; shown.length < SHOWN && lists.some((l) => l.length > k); k += 1)
    for (const l of lists) if (l[k] && shown.length < SHOWN) shown.push(l[k]);
  const pending = rows.filter((r) => !done[r.key]).length;
  const error = results.find((r) => r.error)?.error ?? decide.error;

  return (
    <Card
      title="Waiting for you"
      actions={
        <Link
          to="/approvals"
          className="inline-flex min-h-11 items-center sm:min-h-0 text-sm text-brand-700 hover:underline"
        >
          All approvals →
        </Link>
      }
    >
      <ErrorMessage error={error} />
      <p className="sr-only" aria-live="polite">
        {loading ? '' : `${pending} waiting for your decision`}
      </p>
      {loading ? (
        <div role="status" aria-label="Loading approvals" className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-ink-600">Nothing is waiting for your decision.</p>
      ) : (
        <ul className="stagger divide-y divide-ink-100">
          {shown.map((r) => {
            const state = done[r.key];
            return (
              <li
                key={r.key}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone={r.kind === 'review' ? 'amber' : 'brand'}>{r.type}</Badge>
                    <span className="font-semibold text-ink-900">{r.who}</span>
                  </p>
                  <p className="mt-0.5 text-sm text-ink-700">{r.line ?? `${r.what} · ${r.when}`}</p>
                  {r.detail && (
                    <p className="mt-0.5 line-clamp-2 text-sm text-ink-600">{r.detail}</p>
                  )}
                  {metaOf(r) && <p className="mt-0.5 text-xs text-ink-500">{metaOf(r)}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {state ? (
                    <span
                      className={`inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold ${
                        state === 'approved' ? 'text-success-700' : 'text-ink-600'
                      }`}
                    >
                      {state === 'approved' && <CheckTick />}
                      {state === 'approved' ? 'Approved' : 'Rejected'}
                    </span>
                  ) : r.kind === 'review' ? (
                    <Link
                      to={r.to}
                      aria-label={`Review ${r.type.toLowerCase()} for ${r.who}`}
                      className="inline-flex min-h-9 items-center rounded-[14px] bg-sunk px-3 text-xs font-semibold text-ink-900 hover:bg-ink-200"
                    >
                      Review
                    </Link>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Details of ${r.who}`}
                        onClick={() => {
                          setComment('');
                          setOpen(r);
                        }}
                      >
                        Details
                      </Button>
                      <Button
                        size="sm"
                        disabled={decide.isPending}
                        aria-label={`Approve ${r.type.toLowerCase()} for ${r.who}`}
                        onClick={() => decide.mutate({ row: r, action: 'approve' })}
                      >
                        Approve
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > shown.length && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-600">
          {rows.length - shown.length} more waiting:
          {Object.entries(
            rows
              .filter((r) => !shown.includes(r))
              .reduce((acc, r) => ({ ...acc, [r.type]: (acc[r.type] ?? 0) + 1 }), {}),
          ).map(([type, n]) => (
            <Link
              key={type}
              to="/approvals"
              className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline sm:min-h-0"
            >
              {type} ({n})
            </Link>
          ))}
        </p>
      )}
      <Drawer
        open={Boolean(open)}
        onClose={closeDrawer}
        title={open ? `${open.type}: ${open.who}` : ''}
        footer={
          open && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="danger"
                disabled={decide.isPending || comment.trim().length < 3}
                onClick={() =>
                  decide.mutate({ row: open, action: 'reject', comment: comment.trim() })
                }
              >
                Reject
              </Button>
              <Button
                disabled={decide.isPending}
                onClick={() =>
                  decide.mutate({
                    row: open,
                    action: 'approve',
                    comment: comment.trim() || undefined,
                  })
                }
              >
                Approve
              </Button>
            </div>
          )
        }
      >
        {open && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-ink-500">Request</dt>
              <dd className="text-ink-900">{open.line ?? open.what}</dd>
              <dt className="text-ink-500">When</dt>
              <dd className="text-ink-900">{open.when}</dd>
              {open.extra && (
                <>
                  <dt className="text-ink-500">Approval</dt>
                  <dd className="text-ink-900">{open.extra}</dd>
                </>
              )}
              <dt className="text-ink-500">Reason</dt>
              <dd className="text-ink-900">{open.detail || '—'}</dd>
            </dl>
            <Field
              label="Comment"
              htmlFor="wfy-comment"
              hint="Needed to reject (at least 3 characters); optional to approve."
            >
              <textarea
                id="wfy-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="block w-full rounded-xl border border-field bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-[3px] focus:ring-reward"
              />
            </Field>
            <p className="text-xs text-ink-500">
              An approval cannot be undone here. {REVERSE[open.kind]}
            </p>
          </div>
        )}
      </Drawer>
      <Toast message={toast} onClose={closeToast} duration={6000} />
    </Card>
  );
}
