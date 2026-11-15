import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin-shell';
import { SettingsNav } from '@/components/settings/settings-nav';
import { ZonesEditor } from '@/components/settings/zones-editor';
import { serverApi } from '@/lib/api-server';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Delivery areas' };
export const dynamic = 'force-dynamic';

export default async function DeliveryPage() {
  const user = await requireManager();
  const config = await (await serverApi()).admin.settings().catch(() => null);
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Shop settings</h1>
      <SettingsNav current="/settings/delivery" />
      {config ? (
        <ZonesEditor zones={config.zones} />
      ) : (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Delivery areas could not be loaded. Check that the API is running, then refresh.
        </p>
      )}
    </AdminShell>
  );
}
