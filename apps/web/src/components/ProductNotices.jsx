import { Link } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { Alert } from '@/components/ui';

const REASON = {
  no_subscription: 'your organization does not have this product',
  expired: 'the subscription has expired',
  scheduled: 'the subscription has not started yet',
  suspended: 'the subscription is suspended',
  cancelled: 'the subscription was cancelled',
  grace_period: 'the subscription is in a grace period',
  agreement_pending: 'an owner must accept the product agreement',
  product_unavailable: 'the product is not available',
};

/**
 * Read-only notices for products the organization has (owner decision: a blocked product stays
 * readable but cannot be changed). Shown on every page; the API enforces the same rule.
 */
export function ProductNotices() {
  const auth = useAuth();
  const products = auth.me?.products ?? [];
  if (auth.me?.entitlementMode === 'off') return null;
  const blocked = products.filter((p) => p.visible && p.readOnly);
  const canManage = auth.can('organization.manage');
  // In-app 3-day expiry warning for owners/admins (computed from the date, so never duplicated).
  const soon = canManage ? products.filter((p) => p.visible && p.expiresSoon) : [];
  if (!blocked.length && !soon.length) return null;
  return (
    <div className="mb-6 space-y-2">
      {soon.map((p) => (
        <Alert key={`soon-${p.product}`} tone="amber">
          <strong>{p.name}</strong> subscription ends on{' '}
          {new Date(p.expiresAt).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
          . After that it becomes read-only. Contact Suntek to renew.
        </Alert>
      ))}
      {blocked.map((p) => (
        <Alert key={p.product} tone="amber">
          <strong>{p.name} is read-only</strong>: {REASON[p.reason] ?? 'access is restricted'}
          {p.expiresAt && p.reason === 'expired'
            ? ` (ended ${new Date(p.expiresAt).toLocaleDateString('en-IN')})`
            : ''}
          . You can view existing records but not change them.{' '}
          {p.reason === 'agreement_pending' && canManage ? (
            <Link to="/agreements" className="font-medium underline">
              Review the agreement
            </Link>
          ) : canManage ? (
            'Contact Suntek to restore access.'
          ) : (
            'Contact your administrator.'
          )}
        </Alert>
      ))}
    </div>
  );
}
