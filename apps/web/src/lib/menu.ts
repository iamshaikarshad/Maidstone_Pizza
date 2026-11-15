import { cache } from 'react';
import { menuSchema, type Menu } from '@mp/validation';
import { env } from '@/env';

/**
 * The published menu from the API, or null if it cannot be reached.
 * Deduplicated per request and never reused between requests, so a change made
 * in the admin portal (photo, price, sold out) shows on the next page load.
 */
export const getMenu = cache(async (): Promise<Menu | null> => {
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/v1/menu`, { cache: 'no-store' });
    if (!res.ok) return null;
    return menuSchema.parse(await res.json());
  } catch {
    return null;
  }
});

export { lowestPrice, resolveGroups, type ResolvedGroup } from '@mp/pricing';
