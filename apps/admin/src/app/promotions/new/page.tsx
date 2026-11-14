import type { Metadata } from 'next';
import { AdminShell } from '@/components/admin-shell';
import { PromotionEditor } from '@/components/promotions/promotion-editor';
import { serverApi } from '@/lib/api-server';
import { requireManager } from '@/lib/staff';

export const metadata: Metadata = { title: 'Create an offer' };
export const dynamic = 'force-dynamic';

export default async function NewPromotionPage() {
  const user = await requireManager();
  const menu = await (await serverApi()).admin.menu();
  return (
    <AdminShell user={user}>
      <h1 className="text-2xl">Create an offer</h1>
      <PromotionEditor menu={menu} />
    </AdminShell>
  );
}
