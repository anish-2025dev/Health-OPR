import { useQueries } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { approvalSources } from '@/app/navigation';

/** Counts of everything waiting for this person's decision (report M04: one approval inbox). */
export function useApprovals() {
  const auth = useAuth();
  const sources = approvalSources(auth);
  const results = useQueries({
    queries: sources.map((s) => ({
      queryKey: ['approvals', s.key],
      queryFn: () => apiFetch(s.path),
      refetchInterval: 120_000,
      staleTime: 30_000,
    })),
  });
  const items = sources.map((s, i) => ({
    ...s,
    loading: results[i].isPending,
    error: results[i].error,
    n: results[i].data ? s.count(results[i].data) : 0,
  }));
  return { items, total: items.reduce((sum, i) => sum + i.n, 0) };
}
