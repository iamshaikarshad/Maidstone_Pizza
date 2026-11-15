import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPence } from '@mp/pricing';
import { buttonClasses } from '@mp/ui';
import { reportQuerySchema } from '@mp/validation';
import { AdminShell } from '@/components/admin-shell';
import { StatTiles } from '@/components/stat-tiles';
import { serverApi } from '@/lib/api-server';
import { CHANNEL_LABELS, addDays, formatDay, shopToday } from '@/lib/format';
import { quickRanges } from '@/lib/report';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const input =
  'min-h-11 rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500';
const th = 'py-2 pr-3 font-semibold';
const num = 'py-2 pr-3 text-right tabular-nums';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireManager();
  const raw = await searchParams;
  const today = shopToday();
  const query = reportQuerySchema.safeParse({
    from: one(raw.from) ?? addDays(today, -6),
    to: one(raw.to) ?? today,
  });
  const range = query.success ? query.data : { from: addDays(today, -6), to: today };
  const report = query.success
    ? await (await serverApi()).admin.salesReport(range.from, range.to).catch(() => null)
    : null;
  const t = report?.totals;

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Reports</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Paid orders by the day they were placed, in shop time. Refunds are those made so far on
        those orders. VAT on refunds is estimated in proportion to the amount refunded: check
        figures with your accountant before filing.
      </p>

      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="from" className="block text-sm font-semibold">
            From
          </label>
          <input id="from" name="from" type="date" defaultValue={range.from} className={input} />
        </div>
        <div>
          <label htmlFor="to" className="block text-sm font-semibold">
            To
          </label>
          <input id="to" name="to" type="date" defaultValue={range.to} className={input} />
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Show
        </button>
        {report && (
          <a
            href={`/reports/export?from=${range.from}&to=${range.to}`}
            className={buttonClasses('outline')}
          >
            Download CSV
          </a>
        )}
      </form>
      <nav aria-label="Quick ranges" className="mt-2 flex flex-wrap gap-x-4 text-sm">
        {quickRanges(today).map((r) => (
          <Link key={r.label} href={`/reports?from=${r.from}&to=${r.to}`} className="underline">
            {r.label}
          </Link>
        ))}
      </nav>

      {!query.success && (
        <p role="alert" className="mt-6 font-semibold text-red-700">
          {query.error.issues[0]?.message ?? 'Choose a valid date range.'}
        </p>
      )}
      {query.success && !report && (
        <p role="alert" className="mt-6 font-semibold text-red-700">
          The report could not be loaded. Check that the API is running, then refresh.
        </p>
      )}

      {report && t && (
        <div className="mt-6 space-y-10">
          <StatTiles
            label="Totals for the range"
            items={[
              {
                label: 'Orders',
                value: String(t.orders),
                note: t.refundedOrders ? `${t.refundedOrders} fully refunded` : undefined,
              },
              { label: 'Takings', value: formatPence(t.grossPence) },
              { label: 'Refunded', value: formatPence(t.refundedPence) },
              { label: 'Net takings', value: formatPence(t.grossPence - t.refundedPence) },
              {
                label: 'Average order',
                value: t.orders ? formatPence(Math.round(t.grossPence / t.orders)) : '–',
              },
              { label: 'Discounts given', value: formatPence(t.discountPence) },
              { label: 'VAT on sales', value: formatPence(t.vatPence) },
              {
                label: 'VAT after refunds',
                value: formatPence(t.vatPence - t.vatRefundedPence),
                note: 'Estimated',
              },
            ]}
          />

          <section aria-labelledby="days-heading">
            <h2 id="days-heading" className="text-lg">
              By day
            </h2>
            {report.days.length === 0 ? (
              <p className="mt-2 text-ink-500">No paid orders in this range.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[56rem] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th scope="col" className={th}>
                        Day
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Orders
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Food
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Discounts
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Delivery
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Tips
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Takings
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Refunded
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        VAT
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.days.map((d) => (
                      <tr key={d.day} className="border-t border-ink-900/10">
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {formatDay(d.day)}
                        </th>
                        <td className={num}>{d.orders}</td>
                        <td className={num}>{formatPence(d.foodPence)}</td>
                        <td className={num}>{formatPence(d.discountPence)}</td>
                        <td className={num}>{formatPence(d.deliveryPence)}</td>
                        <td className={num}>{formatPence(d.tipPence)}</td>
                        <td className={num}>{formatPence(d.grossPence)}</td>
                        <td className={num}>{formatPence(d.refundedPence)}</td>
                        <td className={num}>{formatPence(d.vatPence)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-ink-900/20 font-semibold">
                      <th scope="row" className="py-2 pr-3">
                        Total
                      </th>
                      <td className={num}>{t.orders}</td>
                      <td className={num}>{formatPence(t.foodPence)}</td>
                      <td className={num}>{formatPence(t.discountPence)}</td>
                      <td className={num}>{formatPence(t.deliveryPence)}</td>
                      <td className={num}>{formatPence(t.tipPence)}</td>
                      <td className={num}>{formatPence(t.grossPence)}</td>
                      <td className={num}>{formatPence(t.refundedPence)}</td>
                      <td className={num}>{formatPence(t.vatPence)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-10 lg:grid-cols-2">
            <section aria-labelledby="items-heading">
              <h2 id="items-heading" className="text-lg">
                Best sellers
              </h2>
              {report.topItems.length === 0 ? (
                <p className="mt-2 text-ink-500">Nothing sold in this range.</p>
              ) : (
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th scope="col" className={th}>
                        Item
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Sold
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Takings
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topItems.map((item) => (
                      <tr key={item.name} className="border-t border-ink-900/10">
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {item.name}
                        </th>
                        <td className={num}>{item.quantity}</td>
                        <td className={num}>{formatPence(item.revenuePence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section aria-labelledby="kind-heading">
              <h2 id="kind-heading" className="text-lg">
                Delivery and collection
              </h2>
              {report.byKind.length === 0 ? (
                <p className="mt-2 text-ink-500">No orders in this range.</p>
              ) : (
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th scope="col" className={th}>
                        Type
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Orders
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Net takings
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byKind.map((k) => (
                      <tr
                        key={`${k.fulfilment}-${k.channel}`}
                        className="border-t border-ink-900/10"
                      >
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {k.fulfilment === 'delivery' ? 'Delivery' : 'Collection'} ·{' '}
                          {CHANNEL_LABELS[k.channel] ?? k.channel}
                        </th>
                        <td className={num}>{k.orders}</td>
                        <td className={num}>{formatPence(k.netPence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section aria-labelledby="hour-heading">
              <h2 id="hour-heading" className="text-lg">
                Busiest hours
              </h2>
              {report.byHour.length === 0 ? (
                <p className="mt-2 text-ink-500">No orders in this range.</p>
              ) : (
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th scope="col" className={th}>
                        Hour
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Orders
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byHour.map((h) => (
                      <tr key={h.hour} className="border-t border-ink-900/10">
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {String(h.hour).padStart(2, '0')}:00 to{' '}
                          {String((h.hour + 1) % 24).padStart(2, '0')}:00
                        </th>
                        <td className={num}>{h.orders}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section aria-labelledby="offers-heading">
              <h2 id="offers-heading" className="text-lg">
                Offers used
              </h2>
              {report.promotions.length === 0 ? (
                <p className="mt-2 text-ink-500">No offers used in this range.</p>
              ) : (
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-ink-500">
                    <tr>
                      <th scope="col" className={th}>
                        Offer
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Uses
                      </th>
                      <th scope="col" className={th + ' text-right'}>
                        Discount given
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.promotions.map((p) => (
                      <tr key={p.name} className="border-t border-ink-900/10">
                        <th scope="row" className="py-2 pr-3 font-normal">
                          {p.name}
                        </th>
                        <td className={num}>{p.uses}</td>
                        <td className={num}>{formatPence(p.discountPence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
