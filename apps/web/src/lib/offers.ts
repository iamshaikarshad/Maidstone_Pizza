import { cache } from 'react';
import { formatPence } from '@mp/pricing';
import { promotionSchema, type Promotion } from '@mp/validation';
import { z } from 'zod';
import { env } from '@/env';

export type PublicOffer = Promotion & { liveNow: boolean };

const offersSchema = z.array(promotionSchema.extend({ liveNow: z.boolean() }));

/** Offers that apply automatically. An empty list if the API cannot be reached. */
export const getOffers = cache(async (): Promise<PublicOffer[]> => {
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/v1/promotions`, { cache: 'no-store' });
    if (!res.ok) return [];
    return offersSchema.parse(await res.json());
  } catch {
    return [];
  }
});

const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

function clock(value: string): string {
  const [h = 0, m = 0] = value.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, '0')}${suffix}`;
}

/** When and how an offer applies, in plain words, for example "Tuesdays · Collection only". */
export function offerTerms(offer: Promotion, timeZone = 'Europe/London'): string[] {
  const c = offer.rules.conditions;
  const terms: string[] = [];
  if (c.daysOfWeek.length > 0 && c.daysOfWeek.length < 7) {
    terms.push(
      [...c.daysOfWeek]
        .sort()
        .map((d) => DAYS[d])
        .join(', '),
    );
  }
  if (c.timeFrom && c.timeTo) terms.push(`${clock(c.timeFrom)} to ${clock(c.timeTo)}`);
  if (c.minSubtotalPence > 0)
    terms.push(`When you spend ${formatPence(c.minSubtotalPence)} or more`);
  if (c.fulfilment === 'collection') terms.push('Collection only');
  if (c.fulfilment === 'delivery') terms.push('Delivery only');
  if (c.customer === 'first_order') terms.push('Your first order, when signed in');
  if (c.customer === 'returning') terms.push('For returning customers, when signed in');
  if (c.endsAt) {
    terms.push(
      `Ends ${new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'long' }).format(new Date(c.endsAt))}`,
    );
  }
  if (offer.rules.usage.maxPerCustomer === 1) terms.push('Once per customer');
  return terms;
}
