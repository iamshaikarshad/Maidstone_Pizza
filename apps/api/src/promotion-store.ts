import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AdminPromotion, SavePromotionInput } from '@mp/validation';
import { PROMOTION_COLUMNS, toPromotions, type PromotionRow } from './order-store';
import { StoreError } from './menu-store';

// Promotion management for the admin portal. Writes run as the signed-in
// manager (their token), so RLS and the audit log apply. Results per promotion
// come from a service-role function, behind the API's manager check.

export interface PromotionAdminStore {
  list(token: string): Promise<AdminPromotion[]>;
  /** Creates when `id` is null. Returns the id. */
  save(token: string, id: string | null, input: SavePromotionInput): Promise<string>;
  setStatus(token: string, id: string, status: AdminPromotion['status']): Promise<void>;
  remove(token: string, id: string): Promise<void>;
}

function fail(error: { code?: string; message: string }): Error {
  switch (error.code) {
    case '23505':
      return new StoreError('conflict', 'One of those codes is already used by another promotion.');
    case 'P0002':
      return new StoreError('not_found', 'Not found.');
    case '42501':
      return new StoreError('forbidden', 'You do not have access to this.');
    case '23514':
    case '22023':
    case '22P02':
      return new StoreError('invalid', 'Some of the details are not valid.');
    default:
      return new Error(`database error ${error.code ?? ''}: ${error.message}`);
  }
}

export function createPromotionAdminStore(config: {
  supabaseUrl: string;
  publishableKey: string;
  /** Secret-key client, only for the results function. */
  admin: SupabaseClient;
}): PromotionAdminStore {
  const asUser = (token: string) =>
    createClient(config.supabaseUrl, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

  return {
    async list(token) {
      const db = asUser(token);
      const [promotions, codes, stats, codeUses] = await Promise.all([
        db.from('promotions').select(PROMOTION_COLUMNS).order('priority', { ascending: false }),
        db.from('promo_codes').select('code, promotion_id, max_redemptions').order('code'),
        config.admin.rpc('promotion_stats'),
        db.from('promotion_redemptions').select('code').not('code', 'is', null),
      ]);
      for (const result of [promotions, codes, stats, codeUses]) {
        if (result.error) throw fail(result.error);
      }
      const rows = (promotions.data ?? []) as unknown as PromotionRow[];
      const parsed = new Map(toPromotions(rows).map((p) => [p.id, p]));
      const statsBy = new Map(
        ((stats.data ?? []) as Array<Record<string, number | string>>).map((s) => [
          String(s.promotion_id),
          s,
        ]),
      );
      const usesByCode = new Map<string, number>();
      for (const row of (codeUses.data ?? []) as Array<{ code: string }>) {
        usesByCode.set(row.code, (usesByCode.get(row.code) ?? 0) + 1);
      }

      return rows.flatMap((row) => {
        const promotion = parsed.get(row.id);
        if (!promotion) return []; // invalid rules: logged by toPromotions
        const stat = statsBy.get(row.id);
        return [
          {
            ...promotion,
            status: row.status,
            updatedAt: row.updated_at,
            codes: ((codes.data ?? []) as Array<Record<string, unknown>>)
              .filter((c) => c.promotion_id === row.id)
              .map((c) => ({
                code: String(c.code),
                maxRedemptions: (c.max_redemptions as number | null) ?? null,
                redemptions: usesByCode.get(String(c.code)) ?? 0,
              })),
            stats: {
              redemptions: Number(stat?.redemptions ?? 0),
              discountPence: Number(stat?.discount_pence ?? 0),
              revenuePence: Number(stat?.revenue_pence ?? 0),
            },
          },
        ];
      });
    },

    async save(token, id, input) {
      const { data, error } = await asUser(token).rpc('save_promotion', {
        p: {
          id,
          name: input.name,
          description: input.description,
          status: input.status,
          priority: input.priority,
          stacking_group: input.stackingGroup,
          exclusive: input.exclusive,
          auto_apply: input.autoApply,
          rules: input.rules,
          banner_show: input.banner.show,
          banner_headline: input.banner.headline,
          banner_body: input.banner.body,
          codes: input.codes.map((c) => ({ code: c.code, max_redemptions: c.maxRedemptions })),
        },
      });
      if (error) throw fail(error);
      return data as string;
    },

    async setStatus(token, id, status) {
      const { data, error } = await asUser(token)
        .from('promotions')
        .update({ status })
        .eq('id', id)
        .select('id');
      if (error) throw fail(error);
      if (!data?.length) throw new StoreError('not_found', 'Not found.');
    },

    async remove(token, id) {
      const { data, error } = await asUser(token)
        .from('promotions')
        .delete()
        .eq('id', id)
        .select('id');
      if (error) throw fail(error);
      if (!data?.length) throw new StoreError('not_found', 'Not found.');
    },
  };
}
