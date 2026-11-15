import * as SecureStore from 'expo-secure-store';
import { chunkedStorage } from './secure-storage';

// Orders placed on this phone, so a guest can find them again. Each entry holds
// the order's private viewing token (the same one in the confirmation email
// link), so it lives in secure storage, not plain app storage.

export interface SavedOrder {
  id: string;
  number: number;
  token: string | null;
  placedAt: string;
}

const KEY = 'mp.orders.v1';
/** Keep the most recent orders only; older ones are in the emails and the account. */
const LIMIT = 15;
const storage = chunkedStorage(SecureStore);

export function parseSavedOrders(raw: string | null): SavedOrder[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (o): o is SavedOrder =>
        typeof o === 'object' &&
        o !== null &&
        typeof o.id === 'string' &&
        typeof o.number === 'number' &&
        (o.token === null || typeof o.token === 'string') &&
        typeof o.placedAt === 'string',
    );
  } catch {
    return [];
  }
}

/** The list with `order` first, without duplicates, trimmed to the limit. */
export function withOrder(list: SavedOrder[], order: SavedOrder): SavedOrder[] {
  return [order, ...list.filter((o) => o.id !== order.id)].slice(0, LIMIT);
}

export async function loadSavedOrders(): Promise<SavedOrder[]> {
  return parseSavedOrders(await storage.getItem(KEY).catch(() => null));
}

export async function saveOrder(order: SavedOrder): Promise<void> {
  const next = withOrder(await loadSavedOrders(), order);
  await storage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export async function findSavedOrder(id: string): Promise<SavedOrder | null> {
  return (await loadSavedOrders()).find((o) => o.id === id) ?? null;
}
