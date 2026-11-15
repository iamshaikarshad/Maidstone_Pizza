import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin-shell';
import { StaffManager } from '@/components/staff/staff-manager';
import { serverApi } from '@/lib/api-server';
import { requireAdmin } from '@/lib/staff';

export const metadata: Metadata = { title: 'Staff' };
export const dynamic = 'force-dynamic';

export default async function StaffPage() {
  const user = await requireAdmin();
  const staff = await (await serverApi()).admin.staff().catch(() => null);
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Staff</h1>
      <p className="mt-1 max-w-prose text-sm text-ink-500">
        Who can use the kitchen screen and this admin portal. The shop always keeps at least one
        admin.
      </p>
      {staff ? (
        <StaffManager staff={staff} myId={user.id} />
      ) : (
        <p role="alert" className="mt-4 font-semibold text-red-700">
          Staff could not be loaded. Check that the API is running, then refresh.
        </p>
      )}
    </AdminShell>
  );
}
