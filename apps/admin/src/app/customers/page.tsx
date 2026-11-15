import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPence } from '@mp/pricing';
import { Badge, buttonClasses } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { serverApi } from '@/lib/api-server';
import { formatDateTime } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireManager();
  const raw = await searchParams;
  const q = one(raw.q)?.trim() || undefined;
  const page = Math.max(1, Number(one(raw.page)) || 1);
  const result = await (await serverApi()).admin.customers({ q, page }).catch(() => null);

  const pageLink = (to: number) =>
    `/customers?${new URLSearchParams({ ...(q ? { q } : {}), page: String(to) }).toString()}`;

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Customers</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Everyone who has an account or has ordered, one row per email address. Orders and spend
        count paid orders only.
      </p>

      <form method="get" role="search" className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="q" className="block text-sm font-semibold">
            Search
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Name, email or phone"
            className="min-h-11 w-72 rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500"
          />
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Search
        </button>
      </form>

      {result === null ? (
        <p role="alert" className="mt-6 font-semibold text-red-700">
          Customers could not be loaded. Check that the API is running, then refresh.
        </p>
      ) : result.customers.length === 0 ? (
        <p className="mt-6 text-ink-500">No customers match.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-ink-500">{result.total} customers</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Customer
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Phone
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Orders
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Spent
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    Last order
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.customers.map((c) => (
                  <tr key={c.email} className="border-t border-ink-900/10">
                    <th scope="row" className="py-3 pr-3 font-normal">
                      <Link
                        href={`/customers/view?email=${encodeURIComponent(c.email)}`}
                        className="font-semibold underline underline-offset-2"
                      >
                        {c.name || c.email}
                      </Link>
                      <span className="block break-all text-xs text-ink-500">{c.email}</span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {c.userId ? <Badge>Account</Badge> : <Badge>Guest</Badge>}
                        {c.blocked && <Badge tone="red">Blocked</Badge>}
                      </span>
                    </th>
                    <td className="py-3 pr-3">{c.phone}</td>
                    <td className="py-3 pr-3 tabular-nums">{c.orders}</td>
                    <td className="py-3 pr-3 tabular-nums">{formatPence(c.spentPence)}</td>
                    <td className="py-3">
                      {c.lastOrderAt ? formatDateTime(c.lastOrderAt) : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
            {page > 1 && (
              <Link href={pageLink(page - 1)} className="font-semibold underline">
                Previous
              </Link>
            )}
            <span className="text-ink-500">
              Page {page} of {Math.max(1, Math.ceil(result.total / result.pageSize))}
            </span>
            {page * result.pageSize < result.total && (
              <Link href={pageLink(page + 1)} className="font-semibold underline">
                Next
              </Link>
            )}
          </nav>
        </>
      )}
    </AdminShell>
  );
}
