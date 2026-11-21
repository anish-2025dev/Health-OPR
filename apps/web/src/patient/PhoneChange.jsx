import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, ErrorMessage, Field, Input } from '@/components/ui';
import { patientFetch } from './patient-api';

/** Plain-language state for each verification outcome (Suntek Part 2 §12.2). */
const STATE_MESSAGE = {
  OTP_INVALID: { tone: 'red', text: 'Incorrect code. Check the SMS and try again.' },
  OTP_EXPIRED: { tone: 'amber', text: 'This code has expired. Send a new code.' },
  OTP_TOO_MANY_ATTEMPTS: {
    tone: 'red',
    text: 'Too many wrong attempts. Send a new code to try again.',
  },
};

/**
 * Change the phone number used to sign in and to reach the hospitals. Nothing changes until the code
 * sent to the NEW number is entered; on any failure the current number stays as it is.
 */
export function PhoneChangeCard({ currentPhone }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState(null);
  const [removeOld, setRemoveOld] = useState(true);
  const [error, setError] = useState(null);
  const [verified, setVerified] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      const r = await patientFetch('/patient/phone/request', { method: 'POST', body: { phone } });
      setSentTo(r.sentTo);
      setCode('');
    });
  const verify = () =>
    run(async () => {
      const r = await patientFetch('/patient/phone/verify', {
        method: 'POST',
        body: { phone, code: code.trim(), removeOldNumber: removeOld },
      });
      setVerified(r.phone);
      setSentTo(null);
      setPhone('');
      setCode('');
      setOpen(false);
      qc.invalidateQueries();
    });

  const state = error && STATE_MESSAGE[error.code];
  const needsNewCode = error && ['OTP_EXPIRED', 'OTP_TOO_MANY_ATTEMPTS'].includes(error.code);

  return (
    <Card title="My phone number">
      <p className="text-sm text-slate-700">
        {currentPhone} <span className="text-xs text-slate-500">(verified)</span>
      </p>
      {verified && <Alert tone="green">Verified. Your number is now {verified}.</Alert>}
      {!open ? (
        <Button className="mt-3" variant="secondary" size="sm" onClick={() => setOpen(true)}>
          Change number
        </Button>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (sentTo && !needsNewCode) verify();
            else send();
          }}
        >
          <Field label="New mobile number" htmlFor="pc-phone">
            <Input
              id="pc-phone"
              inputMode="tel"
              autoComplete="tel"
              required
              disabled={Boolean(sentTo)}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          {!sentTo && (
            <p className="text-xs text-slate-500">
              Not verified yet. We&apos;ll send a 6-digit code to the new number. Your current
              number keeps working until the new one is verified.
            </p>
          )}
          {sentTo && (
            <>
              <p className="text-sm text-slate-700">
                Code sent to {sentTo}. Verification pending: enter it below.
              </p>
              <Field label="6-digit code" htmlFor="pc-code">
                <Input
                  id="pc-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={removeOld}
                  onChange={(e) => setRemoveOld(e.target.checked)}
                />
                <span>
                  Remove my old number from my profiles.{' '}
                  <span className="text-xs text-slate-500">
                    Untick if family members still use the old number to reach the hospital.
                  </span>
                </span>
              </label>
            </>
          )}
          {state ? <Alert tone={state.tone}>{state.text}</Alert> : <ErrorMessage error={error} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {sentTo && !needsNewCode ? 'Verify new number' : 'Send code'}
            </Button>
            {sentTo && (
              <Button variant="ghost" disabled={busy} onClick={send}>
                Send a new code
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setSentTo(null);
                setError(null);
                setCode('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
