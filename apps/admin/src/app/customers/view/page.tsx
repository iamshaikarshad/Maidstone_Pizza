import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@mp/api-client';
import { formatPence } from '@mp/pricing';
import { Badge } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { CustomerFlags } from '@/components/customers/customer-flags';
import { serverApi } from '@/lib/api-server';
import { STATUS_LABELS, formatDateTime, statusTone } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Customer' };
export const dynamic = 'force-dynamic';

export default async function CustomerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireManager();
  const raw = (await searchParams).email;
  const email = Array.isArray(raw) ? raw[0] : raw;
  if (!email) notFound();
  const customer = await (await serverApi()).admin.customer(email).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
  if (!customer) notFound();

  return (
    <AdminShell user={user}>
      <p className="text-sm">
        <Link href="/customers" className="underline underline-offset-2">
          Customers
        </Link>
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl">{customer.name || customer.email}</h1>
        {customer.userId ? <Badge>Account</Badge> : <Badge>Guest</Badge>}
        {customer.blocked && <Badge tone="red">Blocked</Badge>}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="orders-heading">
          <h2 id="orders-heading" className="text-lg">
            Orders
          </h2>
          <p className="text-sm text-ink-500">
            {customer.stats.orders} paid · {formatPence(customer.stats.spentPence)} spent
            {customer.stats.refundedPence > 0 &&
              ` · ${formatPence(customer.stats.refundedPence)} refunded`}
          </p>
          {customer.orders.length === 0 ? (
            <p className="mt-3 text-ink-500">No orders yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink-900/10 rounded-xl border border-ink-900/10">
              {customer.orders.map((order) => (
                <li
                  key={order.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <span>
                    <Link
                      href={`/orders/${order.id}`}
                      className="font-semibold underline underline-offset-2"
                    >
                      #{order.orderNumber}
                    </Link>{' '}
                    <span className="text-sm text-ink-500">{formatDateTime(order.createdAt)}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <Badge tone={statusTone(order.status)}>{STATUS_LABELS[order.status]}</Badge>
                    <span className="tabular-nums">{formatPence(order.totalPence)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-6">
          <section
            aria-labelledby="contact-heading"
            className="rounded-xl border border-ink-900/10 p-4"
          >
            <h2 id="contact-heading" className="text-lg">
              Contact
            </h2>
            <p className="mt-2 break-all text-sm">{customer.email}</p>
            {customer.phone && (
              <p className="text-sm">
                <a href={`tel:${customer.phone.replace(/\s/g, '')}`} className="underline">
                  {customer.phone}
                </a>
              </p>
            )}
            {customer.accountCreatedAt && (
              <p className="mt-2 text-xs text-ink-500">
                Account since {formatDateTime(customer.accountCreatedAt)}
              </p>
            )}
            <p className="mt-2 text-sm">
              Marketing emails:{' '}
              {customer.marketingOptIn
                ? `yes${customer.marketingOptInAt ? `, agreed ${formatDateTime(customer.marketingOptInAt)}` : ''}`
                : 'no'}
            </p>
          </section>

          <section
            aria-labelledby="flags-heading"
            className="rounded-xl border border-ink-900/10 p-4"
          >
            <h2 id="flags-heading" className="text-lg">
              Staff only
            </h2>
            {customer.userId ? (
              <div className="mt-2">
                <CustomerFlags
                  userId={customer.userId}
                  blocked={customer.blocked}
                  notes={customer.notes}
                />
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-500">
                Guests have no account, so they cannot be blocked or given notes.
              </p>
            )}
          </section>
        </aside>
      </div>
    </AdminShell>
  );
}
