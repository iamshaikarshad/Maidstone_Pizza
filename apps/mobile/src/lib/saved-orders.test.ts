import { describe, expect, it, vi } from 'vitest';
import type { SavedOrder } from './saved-orders';

vi.mock('expo-secure-store', () => ({}));
const { parseSavedOrders, withOrder } = await import('./saved-orders');

const order = (n: number) => ({
  id: `id-${n}`,
  number: 1000 + n,
  token: `t-${n}`,
  placedAt: '2026-11-15T18:00:00Z',
});

describe('orders saved on the phone', () => {
  it('puts the newest first, without duplicates, and keeps 15', () => {
    let list: SavedOrder[] = [order(1), order(2)];
    list = withOrder(list, order(2));
    expect(list.map((o) => o.number)).toEqual([1002, 1001]);
    for (let i = 3; i < 30; i++) list = withOrder(list, order(i));
    expect(list).toHaveLength(15);
    expect(list[0]!.number).toBe(1029);
  });

  it('ignores anything malformed', () => {
    expect(parseSavedOrders('nope')).toEqual([]);
    expect(parseSavedOrders(JSON.stringify([order(1), { id: 3 }]))).toEqual([order(1)]);
  });
});
