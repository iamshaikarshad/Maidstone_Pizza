import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@mp/api-client';
import { formatPence } from '@mp/pricing';
import { Badge } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { OrderActions } from '@/components/orders/order-actions';
import { serverApi } from '@/lib/api-server';
import { CHANNEL_LABELS, STATUS_LABELS, formatDateTime, statusTone } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Order' };
export const dynamic = 'force-dynamic';

const REFUND_STATUS = { requested: 'Sent', succeeded: 'Accepted', failed: 'Failed' } as const;

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireManager();
  const { id } = await params;
  const api = await serverApi();
  const order = await api.admin.order(id).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
  if (!order) notFound();

  const customerLink = `/customers/view?email=${encodeURIComponent(order.customer.email)}`;

  return (
    <AdminShell user={user}>
      <p className="text-sm">
        <Link href="/orders" className="underline underline-offset-2">
          Orders
        </Link>
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl">Order #{order.orderNumber}</h1>
        <Badge tone={statusTone(order.status)}>{STATUS_LABELS[order.status]}</Badge>
      </div>
      <p className="mt-1 text-sm text-ink-500">
        {order.fulfilment === 'delivery' ? 'Delivery' : 'Collection'} ·{' '}
        {CHANNEL_LABELS[order.channel] ?? order.channel} · placed {formatDateTime(order.createdAt)}
        {order.scheduledFor
          ? ` · booked for ${formatDateTime(order.scheduledFor)}`
          : ` · due ${formatDateTime(order.estimatedReadyAt)}`}
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <OrderActions order={order} />

          <section aria-labelledby="items-heading">
            <h2 id="items-heading" className="text-lg">
              Items
            </h2>
            <ul className="mt-2 divide-y divide-ink-900/10 rounded-xl border border-ink-900/10">
              {order.items.map((item, index) => (
                <li key={index} className="flex justify-between gap-4 p-3">
                  <div>
                    <p className="font-semibold">
                      {item.quantity} × {item.name}{' '}
                      <span className="font-normal text-ink-500">({item.variantName})</span>
                    </p>
                    {item.options.length > 0 && (
                      <p className="text-sm text-ink-500">
                        {item.options
                          .map((o) =>
                            o.pricePence ? `${o.name} (+${formatPence(o.pricePence)})` : o.name,
                          )
                          .join(', ')}
                      </p>
                    )}
                    {item.notes && <p className="text-sm">Note: {item.notes}</p>}
                    <p className="text-xs text-ink-500">
                      {item.allergensConfirmed
                        ? item.allergens.length
                          ? `Allergens: ${item.allergens.map((a) => (a.mayContain ? `may contain ${a.code}` : a.code)).join(', ')}`
                          : 'No listed allergens'
                        : 'Allergens not confirmed'}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {formatPence(item.lineTotalPence)}
                    {item.discountPence > 0 && (
                      <span className="block text-xs text-green-700">
                        −{formatPence(item.discountPence)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-3 ml-auto max-w-xs space-y-1 text-sm tabular-nums">
              <div className="flex justify-between">
                <dt>Items</dt>
                <dd>{formatPence(order.subtotalPence)}</dd>
              </div>
              {order.promotions.map((p, i) => (
                <div key={i} className="flex justify-between text-green-700">
                  <dt>
                    {p.name}
                    {p.code ? ` (${p.code})` : ''}
                  </dt>
                  <dd>−{formatPence(p.discountPence)}</dd>
                </div>
              ))}
              {order.fulfilment === 'delivery' && (
                <div className="flex justify-between">
                  <dt>Delivery</dt>
                  <dd>{formatPence(order.deliveryFeePence)}</dd>
                </div>
              )}
              {order.tipPence > 0 && (
                <div className="flex justify-between">
                  <dt>Tip</dt>
                  <dd>{formatPence(order.tipPence)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-ink-900/10 pt-1 font-semibold">
                <dt>Total</dt>
                <dd>{formatPence(order.totalPence)}</dd>
              </div>
              <div className="flex justify-between text-ink-500">
                <dt>Includes VAT</dt>
                <dd>{formatPence(order.vatPence)}</dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="history-heading">
            <h2 id="history-heading" className="text-lg">
              History
            </h2>
            <ol className="mt-2 space-y-2 text-sm">
              {order.timeline.map((event, index) => (
                <li key={index} className="flex flex-wrap gap-x-3">
                  <span className="w-32 shrink-0 tabular-nums text-ink-500">
                    {formatDateTime(event.at)}
                  </span>
                  <span className="font-semibold">{STATUS_LABELS[event.status]}</span>
                  <span className="text-ink-500">
                    {event.actor ??
                      (event.actorRole === 'payment_webhook' ? 'payment' : event.actorRole)}
                    {event.reason ? ` · ${event.reason}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section
            aria-labelledby="customer-heading"
            className="rounded-xl border border-ink-900/10 p-4"
          >
            <h2 id="customer-heading" className="text-lg">
              Customer
            </h2>
            <p className="mt-2 font-semibold">{order.customer.name}</p>
            <p className="text-sm">
              <a href={`tel:${order.customer.phone.replace(/\s/g, '')}`} className="underline">
                {order.customer.phone}
              </a>
            </p>
            <p className="break-all text-sm">{order.customer.email}</p>
            <p className="mt-1 text-xs text-ink-500">
              {order.customer.userId ? 'Has an account' : 'Guest order'}
            </p>
            {order.address && (
              <address className="mt-3 text-sm not-italic">
                {order.address.line1}
                <br />
                {order.address.line2 && (
                  <>
                    {order.address.line2}
                    <br />
                  </>
                )}
                {order.address.town}
                <br />
                {order.address.postcode}
              </address>
            )}
            {order.notes && <p className="mt-3 text-sm">Order note: {order.notes}</p>}
            {order.rejectReason && (
              <p className="mt-3 text-sm text-red-700">Rejected: {order.rejectReason}</p>
            )}
            <p className="mt-3 text-sm">
              <Link href={customerLink} className="font-semibold underline underline-offset-2">
                See this customer
              </Link>
            </p>
          </section>

          <section
            aria-labelledby="payment-heading"
            className="rounded-xl border border-ink-900/10 p-4"
          >
            <h2 id="payment-heading" className="text-lg">
              Payment
            </h2>
            {order.payments.length === 0 && (
              <p className="mt-2 text-sm text-ink-500">No payment was started.</p>
            )}
            {order.payments.map((payment) => (
              <div key={payment.ref} className="mt-2 text-sm">
                <p>
                  <span className="font-semibold">{formatPence(payment.amountPence)}</span> by{' '}
                  {payment.provider === 'simulator' ? 'test payment' : payment.provider} ·{' '}
                  {payment.status.replace(/_/g, ' ')}
                </p>
                {payment.refundedPence > 0 && (
                  <p className="text-red-700">{formatPence(payment.refundedPence)} refunded</p>
                )}
                {payment.disputed && (
                  <p className="font-semibold text-red-700">Disputed with the bank</p>
                )}
                <p className="break-all text-xs text-ink-500">{payment.ref}</p>
              </div>
            ))}
            {order.refunds.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold">Refunds</h3>
                <ul className="mt-1 space-y-2 text-sm">
                  {order.refunds.map((refund) => (
                    <li key={refund.id}>
                      {formatPence(refund.amountPence)} · {REFUND_STATUS[refund.status]} ·{' '}
                      {formatDateTime(refund.createdAt)}
                      <span className="block text-xs text-ink-500">
                        {refund.reason}
                        {refund.requestedBy ? ` · ${refund.requestedBy}` : ''}
                      </span>
                      {refund.error && (
                        <span className="block text-xs text-red-700">{refund.error}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </aside>
      </div>
    </AdminShell>
  );
}
