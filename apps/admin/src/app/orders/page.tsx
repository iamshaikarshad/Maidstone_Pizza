import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPence } from '@mp/pricing';
import { Badge, buttonClasses } from '@mp/ui';
import { ORDER_STATUS_VALUES } from '@mp/validation';
import { AdminShell } from '@/components/admin-shell';
import { serverApi } from '@/lib/api-server';
import { CHANNEL_LABELS, STATUS_LABELS, formatDateTime, statusTone } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

const input =
  'min-h-11 rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500';

type Search = { q?: string; status?: string; from?: string; to?: string; page?: string };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireManager();
  const raw = await searchParams;
  const search: Search = {
    q: one(raw.q),
    status: one(raw.status),
    from: one(raw.from),
    to: one(raw.to),
    page: one(raw.page),
  };
  const page = Math.max(1, Number(search.page) || 1);
  const api = await serverApi();
  const result = await api.admin
    .orders({ q: search.q, status: search.status, from: search.from, to: search.to, page })
    .catch((e: unknown) => (e instanceof Error ? e : new Error('failed')));

  const pageLink = (to: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...search, page: String(to) })) {
      if (value) params.set(key, value);
    }
    return `/orders?${params.toString()}`;
  };

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Orders</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Paid orders, newest first. Search by order number, name, email, phone or postcode to include
        orders whose payment did not go through.
      </p>

      <form method="get" className="mt-4 flex flex-wrap items-end gap-3" role="search">
        <div>
          <label htmlFor="q" className="block text-sm font-semibold">
            Search
          </label>
          <input
            id="q"
            name="q"
            defaultValue={search.q}
            className={input + ' w-64'}
            placeholder="#1042, name, phone…"
          />
        </div>
        <div>
          <label htmlFor="status" className="block text-sm font-semibold">
            Status
          </label>
          <select id="status" name="status" defaultValue={search.status ?? ''} className={input}>
            <option value="">Any paid order</option>
            <option value="RECEIVED,ACCEPTED,PREPARING,READY,OUT_FOR_DELIVERY">In progress</option>
            {ORDER_STATUS_VALUES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="from" className="block text-sm font-semibold">
            From
          </label>
          <input id="from" name="from" type="date" defaultValue={search.from} className={input} />
        </div>
        <div>
          <label htmlFor="to" className="block text-sm font-semibold">
            To
          </label>
          <input id="to" name="to" type="date" defaultValue={search.to} className={input} />
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Find orders
        </button>
        <Link href="/orders" className="min-h-11 content-center text-sm font-semibold underline">
          Clear
        </Link>
      </form>

      {result instanceof Error ? (
        <p role="alert" className="mt-6 font-semibold text-red-700">
          Orders could not be loaded: {result.message}
        </p>
      ) : result.orders.length === 0 ? (
        <p className="mt-6 text-ink-500">No orders match.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-ink-500" aria-live="polite">
            {result.total} {result.total === 1 ? 'order' : 'orders'}
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Order
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Placed
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Customer
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.orders.map((order) => (
                  <tr key={order.id} className="border-t border-ink-900/10">
                    <th scope="row" className="py-3 pr-3 font-normal">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-semibold underline underline-offset-2"
                      >
                        #{order.orderNumber}
                      </Link>
                    </th>
                    <td className="py-3 pr-3">
                      {formatDateTime(order.createdAt)}
                      {order.scheduledFor && (
                        <span className="block text-xs text-ink-500">
                          For {formatDateTime(order.scheduledFor)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      {order.customerName}
                      {order.postcode && (
                        <span className="block text-xs text-ink-500">{order.postcode}</span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      {order.fulfilment === 'delivery' ? 'Delivery' : 'Collection'}
                      <span className="block text-xs text-ink-500">
                        {CHANNEL_LABELS[order.channel] ?? order.channel}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <Badge tone={statusTone(order.status)}>{STATUS_LABELS[order.status]}</Badge>
                    </td>
                    <td className="py-3 text-right tabular-nums">
                      {formatPence(order.totalPence)}
                      {order.refundedPence > 0 && (
                        <span className="block text-xs text-red-700">
                          {formatPence(order.refundedPence)} refunded
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
            {page > 1 && (
              <Link href={pageLink(page - 1)} className="font-semibold underline">
                Newer
              </Link>
            )}
            <span className="text-ink-500">
              Page {page} of {Math.max(1, Math.ceil(result.total / result.pageSize))}
            </span>
            {page * result.pageSize < result.total && (
              <Link href={pageLink(page + 1)} className="font-semibold underline">
                Older
              </Link>
            )}
          </nav>
        </>
      )}
    </AdminShell>
  );
}
