import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ).toString();

/** GET /analytics/intelligence (HMS P8): read-only hospital figures in the caller's scope. */
export const fetchIntelligence = ({ branchId, from, to } = {}) =>
  apiFetch(`/analytics/intelligence?${qs({ branchId, from, to })}`);

export const useIntelligence = (params = {}, { enabled = true } = {}) =>
  useQuery({
    queryKey: ['analytics', 'intelligence', params],
    queryFn: () => fetchIntelligence(params),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled,
  });

/** Who may open the hospital intelligence view (the API checks the same). */
export const canSeeIntelligence = (auth) => auth.can('intelligence.read');
