/** Shown only on staging, for the fictional sample hospital's numbers (the code is not sent by SMS). */
export function StagingCode({ code }) {
  if (!code) return null;
  return (
    <div
      role="status"
      className="rounded-lg border border-warning-300 bg-warning-50 px-4 py-3 text-sm text-warning-900"
    >
      No SMS is sent here. Your code is{' '}
      <span className="font-mono text-base font-bold tracking-widest">{code}</span>
    </div>
  );
}
