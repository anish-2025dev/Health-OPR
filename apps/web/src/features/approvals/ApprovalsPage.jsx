import { Link } from 'react-router';
import { PageHeader, Spinner } from '@/components/ui';
import { useApprovals } from '@/shell/use-approvals';
import { useAuth } from '@/features/auth/auth-context';
import { productVisible } from '@/app/access';
import { productApprovalsCards } from '@/products/registry';

export function ApprovalsPage() {
  const { items, total } = useApprovals();
  const waiting = items.filter((i) => i.n > 0 || i.loading);
  const auth = useAuth();
  return (
    <>
      <PageHeader
        title="Waiting for me"
        description={
          total === 0
            ? 'Nothing is waiting for your decision.'
            : `${total} item${total === 1 ? ' needs' : 's need'} your decision.`
        }
      />
      {/* Product cards, only for products the organization uses (e.g. "My team today"). */}
      {productApprovalsCards()
        .filter((card) => productVisible(auth, card.product) && card.show(auth))
        .map(({ id, Component }) => (
          <div key={id} className="mb-6">
            <Component />
          </div>
        ))}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {waiting.map((i) => (
          <li key={i.key}>
            <Link
              to={i.to}
              className="card-pop interactive flex items-center justify-between gap-3 p-4"
            >
              <span className="text-sm font-medium text-ink-800">{i.label}</span>
              {i.loading ? (
                <Spinner />
              ) : (
                <span className="rounded-full bg-accent px-2.5 py-0.5 text-sm font-bold text-on-bright">
                  {i.n}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {items.some((i) => i.error) && (
        <p className="mt-4 text-xs text-ink-500">
          Some lists could not be loaded; try again later.
        </p>
      )}
    </>
  );
}
