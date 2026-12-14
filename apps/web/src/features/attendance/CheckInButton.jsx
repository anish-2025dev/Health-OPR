import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { Alert, Button, Field, Input } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo, productVisible } from '@/app/access';
import { earlyCheckInQuestion } from './format';
import { getPosition, geofenceMessage } from './geo';

/**
 * Check in / check out from every page (owner request 2026-11-24: the first thing an employee
 * needs, never behind a menu). Same rules as "My attendance": the phone's location must be inside
 * the branch area, then a one-time code confirms it. On the demo the code appears in this window
 * (no SMS account); in the real product it arrives by SMS.
 */
export function CheckInButton() {
  const auth = useAuth();
  const employee = auth.me.employee;
  const hrUsed = productVisible(auth, 'SUNTEK_MGT');
  const today = useQuery({
    queryKey: ['me', 'today'],
    queryFn: () => apiFetch('/me/attendance/today'),
    enabled: Boolean(employee) && hrUsed,
    refetchInterval: 5 * 60_000,
  });
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  // "My attendance" has the full check-in card; no second button there.
  if (!employee || !hrUsed || !today.data || pathname === '/my-attendance') return null;
  const t = today.data;
  const checkingIn = t.nextAction !== 'check_out';
  const readOnly = productInfo(auth, 'SUNTEK_MGT')?.writable === false;
  return (
    <>
      <div className="flex items-center gap-2">
        {t.today?.checkIn && (
          <span className="hidden text-xs text-ink-500 sm:inline">
            In <span className="font-mono">{t.today.checkIn}</span>
            {t.today.checkOut && (
              <>
                {' '}
                · Out <span className="font-mono">{t.today.checkOut}</span>
              </>
            )}
          </span>
        )}
        <Button
          size="sm"
          variant={checkingIn ? 'primary' : 'secondary'}
          className="min-h-11 whitespace-nowrap px-4"
          disabled={readOnly}
          onClick={() => {
            const question = earlyCheckInQuestion(t);
            if (!question || window.confirm(question)) setOpen(true);
          }}
        >
          {checkingIn ? 'Check in' : 'Check out'}
        </Button>
      </div>
      {/* Rendered at the page root: the sticky header's blur would otherwise trap the dialog. */}
      {open &&
        createPortal(<CheckInDialog today={t} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function CheckInDialog({ today, onClose }) {
  const queryClient = useQueryClient();
  // Fixed when the window opens: after the punch, today's next action changes.
  const [action] = useState(today.nextAction === 'check_out' ? 'Check out' : 'Check in');
  const [step, setStep] = useState('locating'); // locating | code | done
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const codeRef = useRef(null);

  const start = useMutation({
    mutationFn: async () =>
      apiFetch('/me/attendance/start', { method: 'POST', body: await getPosition() }),
    onSuccess: (data) => {
      setChallenge(data);
      setStep('code');
    },
    onError: (err) => setError(geofenceMessage(err)),
  });
  const confirm = useMutation({
    mutationFn: () =>
      apiFetch('/me/attendance/confirm', {
        method: 'POST',
        body: { challengeId: challenge.challengeId, code },
      }),
    onSuccess: (data) => {
      setDone(data);
      setStep('done');
      queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err) => setError(err.message),
  });

  // Start reading the location as soon as the window opens: one tap for the employee.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start.mutate();
  }, [start]);
  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkin-title"
    >
      <button
        type="button"
        aria-label="Close"
        className="scrim-in absolute inset-0 bg-scrim"
        onClick={onClose}
      />
      <div className="glass-strong relative m-0 w-full max-w-sm space-y-4 rounded-t-[22px] p-5 sm:m-4 sm:rounded-[22px]">
        <div>
          <h2 id="checkin-title" className="text-lg font-bold text-ink-900">
            {action}
          </h2>
          <p className="text-sm text-ink-500">
            {today.branch.name}
            {today.shift && ` · ${today.shift.name} ${today.shift.start}–${today.shift.end}`}
          </p>
        </div>

        {step === 'locating' && !error && (
          <p className="text-sm text-ink-700" role="status">
            Checking your location…
          </p>
        )}
        {error && <Alert>{error}</Alert>}

        {step === 'code' && challenge && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              confirm.mutate();
            }}
          >
            <p className="text-sm text-ink-700">
              Location confirmed ({Math.round(challenge.distanceM)} m from the branch).{' '}
              {challenge.demoCode
                ? 'No SMS is sent here; your code is below.'
                : `Enter the code sent to ${challenge.sentTo}.`}
            </p>
            {challenge.demoCode && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-brand-600 bg-brand-50 px-4 py-3">
                <span>
                  <span className="block text-xs text-ink-500">Your code</span>
                  <span className="font-mono text-2xl font-bold tracking-widest text-ink-900">
                    {challenge.demoCode}
                  </span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => setCode(challenge.demoCode)}>
                  Use this code
                </Button>
              </div>
            )}
            <Field label="6-digit code" htmlFor="checkin-code">
              <Input
                id="checkin-code"
                ref={codeRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <Button
              type="submit"
              className="w-full"
              disabled={confirm.isPending || code.length !== 6}
            >
              {confirm.isPending ? 'Confirming…' : `Confirm ${action.toLowerCase()}`}
            </Button>
          </form>
        )}

        {step === 'done' && done && (
          <Alert tone="green">
            {done.punchType === 'in' ? 'Checked in' : 'Checked out'} at{' '}
            {done.punchType === 'in' ? done.day.checkIn : done.day.checkOut}.
          </Alert>
        )}

        <div className="flex gap-2">
          {error && step === 'locating' && (
            <Button
              className="flex-1"
              onClick={() => {
                setError(null);
                start.mutate();
              }}
            >
              Try again
            </Button>
          )}
          <Button
            variant={step === 'done' ? 'primary' : 'ghost'}
            className="flex-1"
            onClick={onClose}
          >
            {step === 'done' ? 'Done' : 'Cancel'}
          </Button>
        </div>
      </div>
    </div>
  );
}
