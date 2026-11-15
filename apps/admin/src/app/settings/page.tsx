import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin-shell';
import { SettingsForm } from '@/components/settings/settings-form';
import { SettingsNav } from '@/components/settings/settings-nav';
import { serverApi } from '@/lib/api-server';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Shop settings' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await requireManager();
  const config = await (await serverApi()).admin.settings().catch(() => null);
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Shop settings</h1>
      <SettingsNav current="/settings" />
      {config ? (
        <SettingsForm initial={config.settings} />
      ) : (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Settings could not be loaded. Check that the API is running, then refresh.
        </p>
      )}
    </AdminShell>
  );
}
