import type { CheckoutResult } from '@mp/validation';

// What the payment step needs, held in memory only while the app is open, as
// the website keeps it for one browser tab. The Stripe client secret is meant
// for the device but is never written to storage.

export type PaymentSession = CheckoutResult['payment'];

const sessions = new Map<string, PaymentSession>();
let lastOrderFromBasket: string | null = null;

export function rememberPayment(result: CheckoutResult): void {
  sessions.set(result.orderId, result.payment);
  lastOrderFromBasket = result.orderId;
}

export function recallPayment(orderId: string): PaymentSession | null {
  return sessions.get(orderId) ?? null;
}

/** True once, for the order just placed from the basket: empty the basket when it is paid. */
export function takeBasketClearFor(orderId: string): boolean {
  if (lastOrderFromBasket !== orderId) return false;
  lastOrderFromBasket = null;
  return true;
}
