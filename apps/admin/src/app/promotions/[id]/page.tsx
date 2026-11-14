import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminShell } from '@/components/admin-shell';
import { PromotionEditor } from '@/components/promotions/promotion-editor';
import { serverApi } from '@/lib/api-server';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Edit offer' };
export const dynamic = 'force-dynamic';

export default async function EditPromotionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireManager();
  const { id } = await params;
  const api = await serverApi();
  const [promotions, menu] = await Promise.all([
    api.admin.promotions().catch(() => null),
    api.admin.menu().catch(() => null),
  ]);
  if (promotions === null || menu === null) {
    return (
      <AdminShell user={user}>
        <h1 className="text-2xl">Edit offer</h1>
        <p role="alert" className="mt-4 font-semibold text-red-700">
          This offer could not be loaded. Check that the API is running, then refresh.
        </p>
      </AdminShell>
    );
  }
  const promotion = promotions.find((p) => p.id === id);
  if (!promotion) notFound();
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Edit {promotion.name}</h1>
      <PromotionEditor menu={menu} promotion={promotion} />
    </AdminShell>
  );
}
