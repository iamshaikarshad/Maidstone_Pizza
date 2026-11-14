import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPence } from '@mp/pricing';
import { Badge, buttonClasses } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { PromotionActions } from '@/components/promotions/promotion-actions';
import { serverApi } from '@/lib/api-server';
import { describeReward } from '@/lib/promotion-form';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Offers' };
export const dynamic = 'force-dynamic';

const STATUS = {
  active: { tone: 'green', label: 'Live' },
  paused: { tone: 'neutral', label: 'Paused' },
  draft: { tone: 'neutral', label: 'Draft' },
} as const;

export default async function PromotionsPage() {
  const user = await requireManager();
  const api = await serverApi();
  const [promotions, menu] = await Promise.all([
    api.admin.promotions().catch(() => null),
    api.admin.menu().catch(() => null),
  ]);

  return (
    <AdminShell user={user}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Offers</h1>
        <Link href="/promotions/new" className={buttonClasses('primary')}>
          Create an offer
        </Link>
      </div>
      <p className="mt-2 max-w-prose text-sm text-ink-500">
        Results count paid orders that kept the offer. Offers the shop gave on refunded, rejected or
        cancelled orders are not counted.
      </p>

      {promotions === null && (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Offers could not be loaded. Check that the API is running, then refresh.
        </p>
      )}
      {promotions?.length === 0 && (
        <p className="mt-6 text-ink-500">No offers yet. Create one to get started.</p>
      )}

      {promotions && promotions.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-ink-500">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Offer
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Status
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Uses
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Discount given
                </th>
                <th scope="col" className="py-2 pr-3 font-semibold">
                  Order revenue
                </th>
                <th scope="col" className="py-2 text-right font-semibold">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {promotions.map((promotion) => (
                <tr key={promotion.id} className="border-t border-ink-900/10 align-middle">
                  <th scope="row" className="py-3 pr-3 font-normal">
                    <Link
                      href={`/promotions/${promotion.id}`}
                      className="font-semibold underline underline-offset-2"
                    >
                      {promotion.name}
                    </Link>
                    <span className="block text-ink-500">
                      {describeReward(promotion.rules.reward, menu)}
                    </span>
                    {!promotion.autoApply && (
                      <span className="block text-ink-500">
                        Codes:{' '}
                        {promotion.codes
                          .map(
                            (c) =>
                              `${c.code} (${c.redemptions}${c.maxRedemptions ? `/${c.maxRedemptions}` : ''} used)`,
                          )
                          .join(', ')}
                      </span>
                    )}
                  </th>
                  <td className="py-3 pr-3">
                    <Badge tone={STATUS[promotion.status].tone}>
                      {STATUS[promotion.status].label}
                    </Badge>
                  </td>
                  <td className="py-3 pr-3 tabular-nums">
                    {promotion.stats.redemptions}
                    {promotion.rules.usage.maxRedemptions !== null &&
                      ` of ${promotion.rules.usage.maxRedemptions}`}
                  </td>
                  <td className="py-3 pr-3 tabular-nums">
                    {formatPence(promotion.stats.discountPence)}
                  </td>
                  <td className="py-3 pr-3 tabular-nums">
                    {formatPence(promotion.stats.revenuePence)}
                  </td>
                  <td className="py-3">
                    <PromotionActions promotion={promotion} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
