import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';

/**
 * GET /analytics/role/<view>?range=: read-only role dashboards (hospital views in Suntek-OPR,
 * `hr` in Suntek-HRS). The previous range stays on screen while the next one loads.
 */
export const useRoleView = (view, range, { enabled = true } = {}) =>
  useQuery({
    queryKey: ['analytics', 'role', view, range ?? null],
    queryFn: () => apiFetch(`/analytics/role/${view}${range ? `?range=${range}` : ''}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled,
  });

/** GET /me/analytics: the signed-in employee's own figures. */
export const useSelfAnalytics = ({ enabled = true } = {}) =>
  useQuery({
    queryKey: ['analytics', 'me'],
    queryFn: () => apiFetch('/me/analytics'),
    enabled,
  });
