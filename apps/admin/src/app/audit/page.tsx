import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@mp/ui';
import { AdminShell } from '@/components/admin-shell';
import { serverApi } from '@/lib/api-server';
import { ENTITY_LABELS, formatDateTime } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const ACTIONS = { insert: 'Added', update: 'Changed', delete: 'Removed' } as const;

/** A short, readable value for the change list. */
function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return '(empty)';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireManager();
  const raw = await searchParams;
  const entity = one(raw.entity) || undefined;
  const before = Number(one(raw.before)) || undefined;
  const page = await (await serverApi()).admin.audit({ entity, before }).catch(() => null);

  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Audit log</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Every change to the menu, offers, settings, staff access, customer blocks and refunds, with
        who made it. Order status changes are in each order&apos;s history.
      </p>

      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="entity" className="block text-sm font-semibold">
            Show
          </label>
          <select
            id="entity"
            name="entity"
            defaultValue={entity ?? ''}
            className="min-h-11 rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500"
          >
            <option value="">Everything</option>
            {Object.entries(ENTITY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Show
        </button>
      </form>

      {page === null ? (
        <p role="alert" className="mt-6 font-semibold text-red-700">
          The audit log could not be loaded. Check that the API is running, then refresh.
        </p>
      ) : page.entries.length === 0 ? (
        <p className="mt-6 text-ink-500">Nothing recorded yet.</p>
      ) : (
        <>
          <ol className="mt-6 space-y-3">
            {page.entries.map((entry) => (
              <li key={entry.id} className="rounded-xl border border-ink-900/10 p-4 text-sm">
                <p className="flex flex-wrap gap-x-3">
                  <span className="tabular-nums text-ink-500">{formatDateTime(entry.at)}</span>
                  <span className="font-semibold">
                    {ACTIONS[entry.action]}: {ENTITY_LABELS[entry.entity] ?? entry.entity}
                  </span>
                  <span className="text-ink-500">
                    by {entry.actor ?? entry.actorRole ?? 'system'}
                  </span>
                </p>
                {entry.reason && <p className="mt-1">Reason: {entry.reason}</p>}
                {entry.changes.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs">
                    {entry.changes.slice(0, 12).map((change) => (
                      <li key={change.field} className="break-words">
                        <span className="font-semibold">{change.field.replace(/_/g, ' ')}</span>
                        {entry.action === 'update'
                          ? `: ${show(change.before)} → ${show(change.after)}`
                          : `: ${show(entry.action === 'delete' ? change.before : change.after)}`}
                      </li>
                    ))}
                    {entry.changes.length > 12 && (
                      <li className="text-ink-500">and {entry.changes.length - 12} more</li>
                    )}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <nav aria-label="Pages" className="mt-4 flex gap-4 text-sm">
            {before && (
              <Link
                href={`/audit${entity ? `?entity=${entity}` : ''}`}
                className="font-semibold underline"
              >
                Newest
              </Link>
            )}
            {page.nextBefore && (
              <Link
                href={`/audit?${new URLSearchParams({ ...(entity ? { entity } : {}), before: String(page.nextBefore) }).toString()}`}
                className="font-semibold underline"
              >
                Older
              </Link>
            )}
          </nav>
        </>
      )}
    </AdminShell>
  );
}
