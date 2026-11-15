import Link from 'next/link';
import { formatPence } from '@mp/pricing';
import { buttonClasses } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { PauseSwitch } from '@/components/pause-switch';
import { StatTiles } from '@/components/stat-tiles';
import { serverApi } from '@/lib/api-server';
import { requireManager } from '@/lib/staff';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const user = await requireManager();
  const api = await serverApi();
  const [board, config] = await Promise.all([
    api.admin.dashboard().catch(() => null),
    api.admin.settings().catch(() => null),
  ]);

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Dashboard</h1>

      {!board ? (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Today&apos;s figures could not be loaded. Check that the API is running, then refresh.
        </p>
      ) : (
        <>
          <section
            aria-labelledby="status-heading"
            className={
              'mt-4 rounded-xl border p-4 ' +
              (board.orderingPaused ? 'border-red-500 bg-red-50' : 'border-ink-900/10')
            }
          >
            <h2 id="status-heading" className="text-lg">
              {board.orderingPaused
                ? 'Online ordering is paused'
                : board.shopOpen
                  ? 'Open and taking orders'
                  : 'Closed right now'}
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              {board.busyMode ? 'Busy mode is on: estimates include extra time. ' : ''}
              {!board.orderingPaused && !board.shopOpen
                ? 'Customers can still book for when you open.'
                : ''}
            </p>
            {config && (
              <div className="mt-3">
                <PauseSwitch settings={config.settings} />
              </div>
            )}
          </section>

          {(board.awaitingAcceptance > 0 || board.toReview > 0) && (
            <section
              aria-labelledby="attention-heading"
              className="mt-4 rounded-xl border border-red-500/40 p-4"
            >
              <h2 id="attention-heading" className="text-lg">
                Needs attention
              </h2>
              <ul className="mt-2 space-y-1">
                {board.awaitingAcceptance > 0 && (
                  <li>
                    <Link href="/orders?status=RECEIVED" className="font-semibold underline">
                      {board.awaitingAcceptance} new{' '}
                      {board.awaitingAcceptance === 1 ? 'order is' : 'orders are'} waiting for the
                      kitchen to accept
                    </Link>
                  </li>
                )}
                {board.toReview > 0 && (
                  <li>
                    <Link href="/reviews" className="font-semibold underline">
                      {board.toReview} {board.toReview === 1 ? 'thing' : 'things'} to review
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          )}

          <section aria-labelledby="today-heading" className="mt-6">
            <h2 id="today-heading" className="text-lg">
              Today so far
            </h2>
            <div className="mt-2">
              <StatTiles
                label="Today so far"
                items={[
                  { label: 'Paid orders', value: String(board.today.orders) },
                  { label: 'Takings', value: formatPence(board.today.grossPence) },
                  {
                    label: 'Refunded',
                    value: formatPence(board.today.refundedPence),
                  },
                  { label: 'In progress now', value: String(board.liveOrders) },
                ]}
              />
            </div>
          </section>
        </>
      )}

      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/orders" className={buttonClasses('primary')}>
          Orders
        </Link>
        <Link href="/reports" className={buttonClasses('outline')}>
          Reports
        </Link>
        <Link href="/menu" className={buttonClasses('outline')}>
          Menu
        </Link>
      </div>
    </AdminShell>
  );
}
