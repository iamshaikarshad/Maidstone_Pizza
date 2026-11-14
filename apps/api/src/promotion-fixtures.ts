import { randomUUID } from 'node:crypto';
import {
  promotionRulesSchema,
  type AdminPromotion,
  type Promotion,
  type PromotionConditions,
  type PromotionReward,
} from '@mp/validation';
import { StoreError } from './menu-store';
import type { PromotionAdminStore } from './promotion-store';

// Test helpers for promotions. Not used at runtime.

export function makePromotion(
  reward: PromotionReward,
  over: Partial<Omit<Promotion, 'rules'>> & {
    conditions?: Partial<PromotionConditions>;
    usage?: { maxRedemptions?: number | null; maxPerCustomer?: number | null };
  } = {},
): Promotion {
  const { conditions, usage, ...rest } = over;
  return {
    id: randomUUID(),
    name: 'Test offer',
    description: '',
    priority: 0,
    stackingGroup: 'default',
    exclusive: false,
    autoApply: true,
    banner: { show: false, headline: '', body: '' },
    rules: promotionRulesSchema.parse({
      conditions: conditions ?? {},
      reward,
      usage: usage ?? {},
    }),
    ...rest,
  };
}

export interface FakePromotionAdmin extends PromotionAdminStore {
  calls: Array<{ method: string; token: string; args: unknown[] }>;
  items: Map<string, AdminPromotion>;
}

/** In-memory admin store. A code "TAKEN" conflicts; unknown ids are not found. */
export function fakePromotionAdmin(): FakePromotionAdmin {
  const calls: FakePromotionAdmin['calls'] = [];
  const items = new Map<string, AdminPromotion>();
  const mustExist = (id: string) => {
    if (!items.has(id)) throw new StoreError('not_found', 'Not found.');
  };
  return {
    calls,
    items,
    async list(token) {
      calls.push({ method: 'list', token, args: [] });
      return [...items.values()];
    },
    async save(token, id, input) {
      calls.push({ method: 'save', token, args: [id, input] });
      if (input.codes.some((c) => c.code === 'TAKEN')) {
        throw new StoreError(
          'conflict',
          'One of those codes is already used by another promotion.',
        );
      }
      if (id) mustExist(id);
      const key = id ?? randomUUID();
      items.set(key, {
        id: key,
        name: input.name,
        description: input.description,
        priority: input.priority,
        stackingGroup: input.stackingGroup,
        exclusive: input.exclusive,
        autoApply: input.autoApply,
        rules: input.rules,
        banner: input.banner,
        status: input.status,
        codes: input.codes.map((c) => ({ ...c, redemptions: 0 })),
        stats: { redemptions: 0, discountPence: 0, revenuePence: 0 },
        updatedAt: new Date().toISOString(),
      });
      return key;
    },
    async setStatus(token, id, status) {
      calls.push({ method: 'setStatus', token, args: [id, status] });
      mustExist(id);
      items.get(id)!.status = status;
    },
    async remove(token, id) {
      calls.push({ method: 'remove', token, args: [id] });
      mustExist(id);
      items.delete(id);
    },
  };
}
