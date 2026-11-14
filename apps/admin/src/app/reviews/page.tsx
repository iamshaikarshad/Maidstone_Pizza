import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReviewItem } from '@mp/validation';
import { AdminShell } from '@/components/admin-shell';
import { ResolveReview, RetryJob } from '@/components/orders/review-actions';
import { serverApi } from '@/lib/api-server';
import { REVIEW_REASONS, formatDateTime } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'To review' };
export const dynamic = 'force-dynamic';

function OrderLink({ item }: { item: ReviewItem }) {
  if (!item.orderId) return null;
  return (
    <Link href={`/orders/${item.orderId}`} className="font-semibold underline underline-offset-2">
      Order #{item.orderNumber ?? '?'}
    </Link>
  );
}

export default async function ReviewsPage() {
  const user = await requireManager();
  const api = await serverApi();
  const reviews = await api.admin.reviews().catch(() => null);

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">To review</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Things the system could not sort out on its own. Nothing here is lost: each stays until
        someone deals with it.
      </p>

      {reviews === null && (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          This list could not be loaded. Check that the API is running, then refresh.
        </p>
      )}

      {reviews && (
        <>
          <section aria-labelledby="payments-heading" className="mt-6">
            <h2 id="payments-heading" className="text-lg">
              Payment problems ({reviews.payments.length})
            </h2>
            {reviews.payments.length === 0 ? (
              <p className="mt-2 text-ink-500">None. All payments are in order.</p>
            ) : (
              <ul className="mt-2 space-y-3">
                {reviews.payments.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-red-500/30 bg-red-50/40 p-4"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <OrderLink item={item} />
                      <span className="text-sm text-ink-500">{formatDateTime(item.createdAt)}</span>
                    </div>
                    <p className="mt-1">{REVIEW_REASONS[item.reason] ?? item.reason}</p>
                    {item.detail && <p className="text-sm text-ink-500">Detail: {item.detail}</p>}
                    <div className="mt-3">
                      <ResolveReview id={item.id} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="jobs-heading" className="mt-8">
            <h2 id="jobs-heading" className="text-lg">
              Emails that could not be sent ({reviews.failedJobs.length})
            </h2>
            {reviews.failedJobs.length === 0 ? (
              <p className="mt-2 text-ink-500">None.</p>
            ) : (
              <ul className="mt-2 space-y-3">
                {reviews.failedJobs.map((item) => (
                  <li key={item.id} className="rounded-xl border border-ink-900/10 p-4">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-semibold">
                        {REVIEW_REASONS[item.kind] ?? item.kind}
                      </span>
                      <OrderLink item={item} />
                      <span className="text-sm text-ink-500">
                        {item.attempts} tries · {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    {item.lastError && (
                      <p className="mt-1 text-sm text-ink-500">Last error: {item.lastError}</p>
                    )}
                    <div className="mt-3">
                      <RetryJob id={item.id} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </AdminShell>
  );
}
