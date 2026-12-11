import { Navigate, useLocation } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { Spinner } from '@/components/ui';
import { LoadingScreen } from '@/components/LoadingScreen';

/**
 * Route guards shared by every web build (plan M6b). Hiding a page is a convenience; the API
 * enforces the same permission on every request.
 */

const DEFAULT_NO_ACCESS =
  "Your role doesn't include this section. Ask your organization admin if you need access.";

/** Friendly page for a route the user can't open. */
export function NoAccess({ message = DEFAULT_NO_ACCESS }) {
  return (
    <div className="max-w-md">
      <h1 className="text-xl font-bold text-ink-900">No access</h1>
      <p className="mt-2 text-sm text-ink-600">{message}</p>
    </div>
  );
}

/**
 * A page guard: `permission`, or `allow(auth)`. `visible(auth, pathname)`, when given, sends a page
 * of a product the organization doesn't use home with no hint that it exists. `message` is the
 * no-access text.
 */
export function RequirePermission({ permission, allow, visible, message, children }) {
  const auth = useAuth();
  const location = useLocation();
  if (visible && !visible(auth, location.pathname)) return <Navigate to="/" replace />;
  if (allow ? allow(auth) : auth.can(permission)) return children;
  return <NoAccess message={message} />;
}

/** Signed-in pages: sign-in first, then a forced password change, then the build's layout. */
export function RequireAuth({ layout: Layout }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (auth.me.user.mustChangePassword) return <ChangePasswordPage forced />;
  return <Layout />;
}

/** Full-screen pages (waiting-room display) that need a signed-in user but no navigation. */
export function RequireAuthBare({ children }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <Spinner />;
  if (auth.status === 'anonymous') return <Navigate to="/login" replace />;
  return children;
}
