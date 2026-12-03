import { useEffect, useState } from 'react';
import { onServiceStatus } from '@/lib/api-client';

/**
 * One notice for the whole app while the server reloads the demo data (or wakes up), instead of an
 * error on every panel. Requests wait and continue on their own (see lib/api-client.js).
 */
export function ServiceStatus() {
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => onServiceStatus((s) => setRefreshing(s === 'refreshing')), []);
  if (!refreshing) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 border-b-2 border-outline bg-warning-50 px-4 py-3 text-center text-sm font-medium text-warning-900"
    >
      <span
        className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        aria-hidden="true"
      />
      Loading fresh sample data. This takes 1 to 3 minutes; the page continues on its own.
    </div>
  );
}
