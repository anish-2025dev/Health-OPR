import { ThemeToggle } from '@/components/ThemeToggle';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import {
  Alert,
  Badge,
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  SkipLink,
  Spinner,
} from '@/components/ui';
import {
  platformFetch,
  refreshPlatformSession,
  setPlatformAuthLost,
  setPlatformToken,
} from './platform-api';
import { ProductsCard } from './ProductsCard';
import { ModulesCard } from './ModulesCard';
import { AgreementsPage } from './AgreementsPage';
import { formatDateTime } from '@/lib/format';

/**
 * Platform console for the operator's own team: onboard clients (hospitals and companies), send owner sign-in links, suspend or
 * reactivate. Shows counts only, never patient or employee records.
 */
const Ctx = createContext(null);
const usePlatform = () => useContext(Ctx);

function Provider({ children }) {
  const qc = useQueryClient();
  const [state, setState] = useState({ status: 'loading', me: null });
  const lost = useCallback(() => {
    setPlatformToken(null);
    qc.removeQueries({ queryKey: ['platform'] });
    setState({ status: 'anonymous', me: null });
  }, [qc]);
  const loadMe = useCallback(async () => {
    const me = await platformFetch('/me');
    setState({ status: 'authenticated', me });
  }, []);
  useEffect(() => {
    setPlatformAuthLost(lost);
    refreshPlatformSession().then((ok) => (ok ? loadMe().catch(lost) : lost()));
  }, [lost, loadMe]);
  const value = useMemo(
    () => ({
      ...state,
      async signIn(email, password) {
        const r = await platformFetch('/auth/login', {
          method: 'POST',
          body: { email, password },
          auth: false,
        });
        setPlatformToken(r.accessToken);
        await loadMe();
      },
      async signOut() {
        await platformFetch('/auth/logout', { method: 'POST', auth: false }).catch(() => {});
        lost();
      },
      reload: loadMe,
    }),
    [state, lost, loadMe],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function Shell({ children }) {
  const p = usePlatform();
  return (
    <div className="min-h-screen">
      <SkipLink />
      <header className="glass sticky top-2 z-20 mx-2 mt-2 rounded-[20px] text-ink-900 sm:top-4 sm:mx-4 sm:mt-4">
        {/* Phones: name and Sign out on the first row, the links and theme below (owner request
            2026-12-15). Wider screens keep one row with Sign out last. */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6">
          <Link to="/platform" className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span className="font-display text-xl leading-none">
              Suntek · Platform<span className="hidden sm:inline"> console</span>
            </span>
          </Link>
          {p.status === 'authenticated' && (
            <>
              <Button
                size="sm"
                variant="secondary"
                className="ml-auto whitespace-nowrap sm:order-last sm:ml-0"
                onClick={() => p.signOut()}
              >
                Sign out
              </Button>
              <div className="flex w-full items-center gap-3 text-sm sm:ml-auto sm:w-auto">
                <Link to="/platform" className="text-ink-700 hover:text-ink-900 hover:underline">
                  Clients
                </Link>
                <Link
                  to="/platform/agreements"
                  className="text-ink-700 hover:text-ink-900 hover:underline"
                >
                  Agreements
                </Link>
                <span className="hidden text-ink-500 sm:inline">{p.me.fullName}</span>
                <span className="ml-auto sm:ml-0">
                  <ThemeToggle />
                </span>
              </div>
            </>
          )}
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="page-enter mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6 sm:py-8"
      >
        {children}
      </main>
    </div>
  );
}

function SignIn() {
  const p = usePlatform();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-sm">
      <Card title="Platform console sign-in">
        <p className="mb-3 text-sm text-ink-600">
          For the Suntek operations team only. Client staff sign in on the main login page.
        </p>
        <ErrorMessage error={error} />
        <form
          className="mt-2 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await p.signIn(email, password);
            } catch (err) {
              setError(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Email" htmlFor="pe">
            <Input
              id="pe"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password" htmlFor="pp">
            <Input
              id="pp"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={busy}>
            Sign in
          </Button>
        </form>
      </Card>
    </div>
  );
}

function ChangePassword() {
  const p = usePlatform();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const save = useMutation({
    mutationFn: () => platformFetch('/me/password', { method: 'POST', body: form }),
    onSuccess: () => p.reload(),
  });
  return (
    <div className="mx-auto max-w-sm">
      <Card title="Set your own password">
        <p className="mb-3 text-sm text-ink-600">
          Replace the temporary password before continuing (at least 12 characters).
        </p>
        <ErrorMessage error={save.error} />
        <form
          className="mt-2 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Temporary password" htmlFor="cp">
            <Input
              id="cp"
              type="password"
              required
              value={form.currentPassword}
              onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
            />
          </Field>
          <Field label="New password" htmlFor="np">
            <Input
              id="np"
              type="password"
              minLength={12}
              required
              value={form.newPassword}
              onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={save.isPending}>
            Save password
          </Button>
        </form>
      </Card>
    </div>
  );
}

const STATUS_TONE = { active: 'green', suspended: 'red', closed: 'slate' };

/** Asks for a reason; an empty answer says so instead of doing nothing silently. Null: no change. */
function askReason(question) {
  const reason = window.prompt(question);
  if (reason === null) return null;
  if (!reason.trim()) {
    window.alert('A reason is needed. Nothing was changed.');
    return null;
  }
  return reason.trim();
}
const fmt = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

function CopyLink({ url, expiresAt }) {
  const [copied, setCopied] = useState(false);
  return (
    <Alert tone="green">
      <p className="font-medium">
        One-time sign-in link for the owner (valid until {fmt(expiresAt)})
      </p>
      <p className="mt-1 font-mono text-xs break-all">{url}</p>
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        <a
          className="rounded-lg border border-ink-300 bg-surface px-2.5 py-1 text-xs font-medium text-ink-700"
          href={`https://wa.me/?text=${encodeURIComponent(`Your Suntek account is ready. Set your password here (link works once): ${url}`)}`}
          target="_blank"
          rel="noreferrer"
        >
          Share on WhatsApp
        </a>
      </div>
      <p className="mt-2 text-xs">
        Send it only to the owner. It works once; you can create a new one any time.
      </p>
    </Alert>
  );
}

function Hospitals() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ['platform', 'orgs'],
    queryFn: () => platformFetch('/organizations'),
  });
  const [form, setForm] = useState(null);
  const [created, setCreated] = useState(null);
  const create = useMutation({
    mutationFn: (body) => platformFetch('/organizations', { method: 'POST', body }),
    onSuccess: (r) => {
      setCreated(r);
      setForm(null);
      qc.invalidateQueries({ queryKey: ['platform', 'orgs'] });
    },
  });
  const set = (k) => (e) => {
    const v = e.target.value;
    setForm((f) => ({
      ...f,
      [k]: v,
      ...(k === 'name' && !f.codeTouched
        ? {
            code: v
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 50),
          }
        : {}),
      ...(k === 'code' ? { codeTouched: true } : {}),
    }));
  };
  const rows = list.data?.data ?? [];
  return (
    <>
      <PageHeader
        title="Clients"
        description="Every client organization on the platform. Each one's data is separate; this console shows counts only."
        actions={
          !form && (
            <Button
              onClick={() => (
                setCreated(null),
                setForm({ name: '', code: '', ownerName: '', ownerEmail: '', branchName: 'Main' })
              )}
            >
              Onboard a client
            </Button>
          )
        }
      />
      {created && (
        <div className="mb-6 space-y-2">
          <Alert tone="green">
            <strong>{created.name}</strong> created with client code <strong>{created.code}</strong>
            .{' '}
            <button
              type="button"
              className="underline"
              onClick={() => navigate(`/platform/hospitals/${created.id}`)}
            >
              Open
            </button>
          </Alert>
          <CopyLink url={created.invite.url} expiresAt={created.invite.expiresAt} />
        </div>
      )}
      {form && (
        <Card title="Onboard a client" className="mb-6">
          <ErrorMessage error={create.error} />
          <form
            className="mt-2 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const { name, code, ownerName, ownerEmail, branchName } = form;
              create.mutate({ name, code, ownerName, ownerEmail, branchName });
            }}
          >
            <Field label="Client name" htmlFor="hn">
              <Input id="hn" required value={form.name} onChange={set('name')} />
            </Field>
            <Field
              label="Client code"
              htmlFor="hc"
              hint="Patients and employees type this; also in the QR link. Lowercase, digits, dashes."
            >
              <Input
                id="hc"
                required
                pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]"
                value={form.code}
                onChange={set('code')}
              />
            </Field>
            <Field label="Owner's full name" htmlFor="on">
              <Input id="on" required value={form.ownerName} onChange={set('ownerName')} />
            </Field>
            <Field label="Owner's email (their login)" htmlFor="oe">
              <Input
                id="oe"
                type="email"
                required
                value={form.ownerEmail}
                onChange={set('ownerEmail')}
              />
            </Field>
            <Field label="First branch name" htmlFor="bn">
              <Input id="bn" required value={form.branchName} onChange={set('branchName')} />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={create.isPending}>
                Create client
              </Button>
              <Button variant="ghost" onClick={() => setForm(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
      <Card>
        {list.isPending && <Spinner />}
        <ErrorMessage error={list.error} />
        {rows.length === 0 && list.data && <p className="text-sm text-ink-500">No clients yet.</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">Client</th>
                  <th className="py-2 pr-4">Owner</th>
                  <th className="py-2 pr-4">Branches</th>
                  <th className="py-2 pr-4">Staff</th>
                  <th className="py-2 pr-4">Employees</th>
                  <th className="py-2 pr-4">Patients</th>
                  <th className="py-2 pr-4">Since</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2 pr-4">
                      <Link
                        to={`/platform/hospitals/${o.id}`}
                        className="font-medium text-brand-700"
                      >
                        {o.name}
                      </Link>
                      <span className="block font-mono text-xs text-ink-500">{o.code}</span>
                    </td>
                    <td className="py-2 pr-4">
                      {o.owners.map((w) => (
                        <span key={w.id} className="block">
                          {w.fullName}
                          {!w.activated && (
                            <span className="ml-1 text-xs text-warning-700">
                              (link not used yet)
                            </span>
                          )}
                        </span>
                      ))}
                    </td>
                    <td className="py-2 pr-4">{o.counts.branches}</td>
                    <td className="py-2 pr-4">{o.counts.staff}</td>
                    <td className="py-2 pr-4">{o.counts.employees}</td>
                    <td className="py-2 pr-4">{o.counts.patients}</td>
                    <td className="py-2 pr-4">{fmt(o.createdAt)}</td>
                    <td className="py-2">
                      <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function Hospital() {
  const { id } = useParams();
  const qc = useQueryClient();
  const org = useQuery({
    queryKey: ['platform', 'org', id],
    queryFn: () => platformFetch(`/organizations/${id}`),
  });
  const [link, setLink] = useState(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['platform', 'org', id] });
    qc.invalidateQueries({ queryKey: ['platform', 'orgs'] });
  };
  const invite = useMutation({
    mutationFn: (userId) =>
      platformFetch(`/organizations/${id}/invites`, { method: 'POST', body: { userId } }),
    onSuccess: (r) => (setLink(r), refresh()),
  });
  const status = useMutation({
    mutationFn: ({ action, reason }) =>
      platformFetch(`/organizations/${id}/${action}`, { method: 'POST', body: { reason } }),
    onSuccess: refresh,
  });
  const fallback = useMutation({
    mutationFn: ({ enabled, reason }) =>
      platformFetch(`/organizations/${id}/otp-sms-fallback`, {
        method: 'PUT',
        body: { enabled, reason },
      }),
    onSuccess: refresh,
  });
  if (org.isPending) return <Spinner />;
  if (org.error) return <ErrorMessage error={org.error} />;
  const o = org.data;
  const ask = (action) => {
    const reason = askReason(
      action === 'suspend'
        ? 'Why is this client being suspended? Everyone will be signed out.'
        : 'Reason for reactivating',
    );
    if (reason) status.mutate({ action, reason });
  };
  return (
    <>
      <Link to="/platform" className="text-sm text-brand-700">
        ← All clients
      </Link>
      <PageHeader
        title={o.name}
        description={`Client code: ${o.code} · on Suntek since ${fmt(o.createdAt)}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
            {o.status === 'active' ? (
              <Button variant="danger" onClick={() => ask('suspend')}>
                Suspend
              </Button>
            ) : (
              <Button onClick={() => ask('reactivate')}>Reactivate</Button>
            )}
          </div>
        }
      />
      <ErrorMessage error={invite.error || status.error || fallback.error} />
      {link && (
        <div className="mb-4">
          <CopyLink url={link.url} expiresAt={link.expiresAt} />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Usage">
          <dl className="grid grid-cols-2 gap-4">
            {Object.entries(o.counts).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-ink-500 capitalize">{k}</dt>
                <dd className="text-2xl font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Owners">
          <ul className="space-y-3 text-sm">
            {o.owners.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{w.fullName}</span>
                  <span className="block text-xs text-ink-500">
                    {w.email} ·{' '}
                    {w.activated
                      ? `last sign-in ${fmt(w.lastLoginAt)}`
                      : 'has not used the sign-in link yet'}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => invite.mutate(w.id)}
                  disabled={invite.isPending || o.status !== 'active'}
                >
                  New sign-in link
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-500">
            A new link also helps an owner who forgot their password. Owners add their own admins
            and staff inside the organization.
          </p>
        </Card>
        <ProductsCard orgId={id} />
        <ModulesCard orgId={id} />
        <Card title="Employee sign-in codes">
          <p className="text-sm text-ink-700">
            Codes go on WhatsApp from the Suntek number. SMS fallback is{' '}
            <strong>{o.otpSmsFallback ? 'on' : 'off'}</strong>: when on, a code WhatsApp cannot
            deliver is sent by SMS. The owner can change this too.
          </p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            disabled={fallback.isPending}
            onClick={() => {
              const reason = askReason(
                `Reason for turning SMS fallback ${o.otpSmsFallback ? 'off' : 'on'}`,
              );
              if (reason) fallback.mutate({ enabled: !o.otpSmsFallback, reason });
            }}
          >
            {o.otpSmsFallback ? 'Turn off SMS fallback' : 'Turn on SMS fallback'}
          </Button>
        </Card>
        <Card title="History" className="lg:col-span-2">
          <ul className="divide-y divide-ink-100 text-sm">
            {o.history.map((h) => (
              <li key={`${h.action}-${h.at}`} className="py-2">
                {formatDateTime(h.at)} · {h.action.replace('platform.', '').replace(/_/g, ' ')}
                {h.by ? ` by ${h.by}` : ''}
                {h.reason ? ` — ${h.reason}` : ''}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function Gate({ children }) {
  const p = usePlatform();
  if (p.status === 'loading') return <Spinner />;
  if (p.status === 'anonymous') return <SignIn />;
  if (p.me.mustChangePassword) return <ChangePassword />;
  return children;
}

export function PlatformApp() {
  return (
    <Provider>
      <Shell>
        <Gate>
          <Routes>
            <Route index element={<Hospitals />} />
            <Route path="hospitals/:id" element={<Hospital />} />
            <Route path="agreements" element={<AgreementsPage />} />
            <Route path="*" element={<Navigate to="/platform" replace />} />
          </Routes>
        </Gate>
      </Shell>
    </Provider>
  );
}
