import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { MgtAppContent } from '@/mgt/MgtApp';
import { OpsAppContent } from '@/ops/OpsApp';
import { App } from './App';
import { PAGES, RULES, canOpen, pathIn, viewIn } from './page-permissions';

/**
 * Rule 5 (multi-product plan M6a): every build guards every page as the table says, opened by
 * direct URL. For each page and build, a user who may open it sees the page and a user who may not
 * sees "No access". Every permission check in a page's file is in the table.
 */

const BUILDS = { app: App, mgt: MgtAppContent, ops: OpsAppContent };
const SRC = path.resolve(__dirname, '..');

const json = (status, body) => ({
  ok: status < 400,
  status,
  statusText: 'x',
  json: async () => body,
});

/** The smallest signed-in user the page's view rule allows. */
function allowedUser(view) {
  switch (view) {
    case 'employee':
      return { employee: { id: 'e1', isManager: false } };
    case 'manager':
      return { employee: { id: 'e1', isManager: true } };
    case 'attendanceRequests':
      return { permissions: ['attendance.manage'] };
    case 'employeeAttendance':
      return { permissions: ['attendance.read'] };
    case 'leaveAdmin':
      return { permissions: ['leave.read'] };
    case 'messagesAdmin':
      return { permissions: ['employees.manage'] };
    case 'analytics':
      return { permissions: ['appointments.read'] };
    case 'workforceAnalytics':
      return { permissions: ['employees.read', 'attendance.read'] };
    case 'tasks':
      return { permissions: ['tasks.read'] };
    case 'requests':
      return { permissions: ['shift_requests.read'] };
    case 'timeline':
      return { permissions: ['patients.read'], modules: { clinical: true } };
    case 'signedIn':
      return {};
    default:
      return { permissions: [view] };
  }
}

function me({ permissions = [], employee = null, modules = {} }) {
  return {
    user: { id: 'u1', email: 'u@example.test', fullName: 'Test User', mustChangePassword: false },
    organization: { id: 'org1', name: 'Test Hospital', slug: 'test', timezone: 'Asia/Kolkata' },
    roles: [{ role: 'organization_admin', label: 'Admin', branchId: null }],
    permissions,
    modules,
    branchIds: null,
    employee,
    departmentScope: null,
    products: [
      { product: 'SUNTEK_MGT', visible: true, writable: true },
      { product: 'SUNTEK_OPS', visible: true, writable: true },
    ],
    entitlementMode: 'enforce',
  };
}

const authLike = (user) => {
  const m = me(user);
  return { me: m, can: (p) => m.permissions.includes(p), moduleOn: (c) => Boolean(m.modules[c]) };
};

async function open(build, url, user) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init = {}) => {
    const p = String(u).replace(/^.*\/api\/v1/, '');
    if (p === '/auth/refresh') return json(200, { accessToken: 'tok' });
    if (p.startsWith('/auth/me')) return json(200, me(user));
    if ((init.method ?? 'GET') === 'GET') return json(404, { error: { code: 'NOT_MOCKED' } });
    return json(404, { error: { code: 'NOT_MOCKED' } });
  });
  tokenStore.clear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Build = BUILDS[build];
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <AuthProvider>
          <Build />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // Signed in: the layout's account menu is there.
  await screen.findAllByText('Test User', {}, { timeout: 3000 });
}

const noAccess = () => screen.queryByRole('heading', { name: 'No access' });
const concrete = (p) => p.replace(/:[a-zA-Z]+/g, 'x1');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the page table', () => {
  it('every view is a known rule or a permission, and every page has a file', () => {
    for (const page of PAGES) {
      for (const build of page.builds) {
        const view = viewIn(page, build);
        expect(RULES[view] || /^[a-z_]+\.[a-z_]+$/.test(view), page.path).toBeTruthy();
      }
      expect(fs.existsSync(path.join(SRC, page.file)), page.file).toBe(true);
      expect(page.builds.length, page.path).toBeGreaterThan(0);
    }
  });

  it('the allowed user may open the page and a user without permissions may not', () => {
    for (const page of PAGES) {
      for (const build of page.builds) {
        const view = viewIn(page, build);
        expect(canOpen(page, authLike(allowedUser(view)), build), page.path).toBe(true);
        if (view !== 'signedIn') expect(canOpen(page, authLike({}), build), page.path).toBe(false);
      }
    }
  });

  it("every permission check in a page's file is that file's view or action permission", () => {
    const byFile = new Map();
    for (const page of PAGES) {
      const listed = byFile.get(page.file) ?? new Set();
      for (const view of [page.view, ...Object.values(page.views ?? {})]) {
        if (!RULES[view]) listed.add(view);
      }
      for (const p of Object.values(page.actions ?? {})) listed.add(p);
      byFile.set(page.file, listed);
    }
    for (const [file, listed] of byFile) {
      const source = fs.readFileSync(path.join(SRC, file), 'utf8');
      const used = [...source.matchAll(/\.can\('([^']+)'\)/g)].map((m) => m[1]);
      expect(
        used.filter((p) => !listed.has(p)),
        file,
      ).toEqual([]);
    }
  });
});

describe.each(Object.keys(BUILDS))('build %s guards every page by direct URL', (build) => {
  const pages = PAGES.filter((p) => p.builds.includes(build));
  it.each(pages.map((p) => [pathIn(p, build), p]))('%s', async (url, page) => {
    const view = viewIn(page, build);
    await open(build, concrete(url), allowedUser(view));
    expect(noAccess(), `${url} allowed`).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    if (view === 'signedIn') return;
    await open(build, concrete(url), {});
    expect(noAccess(), `${url} denied`).not.toBeNull();
  });
});
