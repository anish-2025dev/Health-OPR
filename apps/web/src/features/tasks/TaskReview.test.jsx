import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';

const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});
afterEach(() => vi.restoreAllMocks());
const ORG = { id: 'o1', name: 'Sunrise Clinic', slug: 'sunrise', timezone: 'Asia/Kolkata' };
const LEAD_ME = {
  user: { id: 'u5', email: null, fullName: 'Lata Lead', mustChangePassword: false },
  organization: ORG,
  roles: [{ role: 'employee', label: 'Employee', branchId: null }],
  permissions: ['holidays.read'],
  branchIds: null,
  employee: {
    id: 'e1',
    employeeNumber: 'EMP-1',
    fullName: 'Lata Lead',
    branchId: 'b1',
    status: 'active',
    isManager: true,
  },
};
const WORKER_ME = {
  ...LEAD_ME,
  user: { id: 'u9', email: null, fullName: 'Ravi', mustChangePassword: false },
  employee: { ...LEAD_ME.employee, id: 'e2', fullName: 'Ravi', isManager: false },
};
const TASK = {
  id: 'k1',
  title: 'Restock ward B',
  description: null,
  priority: 'medium',
  status: 'in_review',
  startDate: null,
  deadline: null,
  isOverdue: false,
  completedAt: null,
  completionNotes: 'All shelves done',
  requiresReview: true,
  review: null,
  assignedTo: { id: 'e2', fullName: 'Ravi', employeeNumber: 'EMP-2' },
  assignedBy: { id: 'u5', fullName: 'Lata Lead' },
  department: null,
  branchId: 'b1',
  createdAt: '2026-11-20T05:00:00Z',
  updatedAt: '2026-11-21T05:00:00Z',
};
const SUMMARY = {
  total: 1,
  pending: 0,
  inProgress: 0,
  onHold: 0,
  inReview: 1,
  completed: 0,
  cancelled: 0,
  overdue: 0,
};

function renderAt(path, me, routes) {
  const calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${
      String(url)
        .replace(/^.*\/api\/v1/, '')
        .split('?')[0]
    }`;
    if (key === 'POST /auth/refresh') return json(200, { accessToken: 't', expiresIn: 900 });
    if (key === 'GET /auth/me') return json(200, me);
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    return routes[key] ? routes[key]() : json(200, { data: [], total: 0 });
  });
  tokenStore.clear();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('task review', () => {
  it('the team leader sends a task back with a note', async () => {
    const calls = renderAt('/tasks', LEAD_ME, {
      'GET /tasks': () => json(200, { total: 1, data: [TASK] }),
      'GET /tasks/analytics': () => json(200, { summary: SUMMARY, workloads: [] }),
      'GET /tasks/k1': () => json(200, { ...TASK, comments: [] }),
      'POST /tasks/k1/review': () => json(200, { ...TASK, status: 'in_progress' }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Restock ward B/ }));
    expect(screen.getByText(/Marked done: All shelves done/)).toBeTruthy();
    await user.type(screen.getByLabelText('What still needs doing'), 'Gloves missing');
    await user.click(screen.getByRole('button', { name: 'Send back' }));
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'POST /tasks/k1/review')?.body).toEqual({
        decision: 'return',
        comment: 'Gloves missing',
      }),
    );
  });

  it('the employee sees "Send for review" and the returned note', async () => {
    renderAt('/my-tasks', WORKER_ME, {
      'GET /me/tasks': () =>
        json(200, {
          summary: SUMMARY,
          data: [
            {
              ...TASK,
              status: 'in_progress',
              review: { comment: 'Gloves missing', reviewedAt: '2026-11-21T06:00:00Z' },
            },
          ],
        }),
    });
    expect(await screen.findByText('Returned: Gloves missing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send for review' })).toBeTruthy();
  });
});
