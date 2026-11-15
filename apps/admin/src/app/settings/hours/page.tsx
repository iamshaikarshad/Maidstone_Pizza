import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin-shell';
import { ClosuresEditor, HoursForm } from '@/components/settings/hours-form';
import { SettingsNav } from '@/components/settings/settings-nav';
import { serverApi } from '@/lib/api-server';
import { shopToday } from '@/lib/format';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Opening hours' };
export const dynamic = 'force-dynamic';

export default async function HoursPage() {
  const user = await requireManager();
  const config = await (await serverApi()).admin.settings().catch(() => null);
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Shop settings</h1>
      <SettingsNav current="/settings/hours" />
      {config ? (
        <>
          <HoursForm initial={config.hours} />
          <ClosuresEditor closures={config.closures} today={shopToday()} />
        </>
      ) : (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Opening hours could not be loaded. Check that the API is running, then refresh.
        </p>
      )}
    </AdminShell>
  );
}
