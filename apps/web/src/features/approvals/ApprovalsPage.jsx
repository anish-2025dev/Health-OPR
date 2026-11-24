import { Link } from 'react-router';
import { PageHeader, Spinner } from '@/components/ui';
import { useApprovals } from './use-approvals';

export function ApprovalsPage() {
  const { items, total } = useApprovals();
  const waiting = items.filter((i) => i.n > 0 || i.loading);
  return (
    <>
      <PageHeader
        title="Waiting for me"
        description={
          total === 0
            ? 'Nothing is waiting for your decision.'
            : `${total} item${total === 1 ? '' : 's'} need your decision.`
        }
      />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {waiting.map((i) => (
          <li key={i.key}>
            <Link
              to={i.to}
              className="card-pop flex items-center justify-between gap-3 rounded-[18px] bg-surface p-4 hover:border-brand-600"
            >
              <span className="text-sm font-medium text-ink-800">{i.label}</span>
              {i.loading ? (
                <Spinner />
              ) : (
                <span className="rounded-full border-2 border-outline bg-accent px-2.5 py-0.5 text-sm font-bold text-on-bright">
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
