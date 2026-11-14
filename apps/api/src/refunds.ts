import type { OrderDeps } from './checkout';
import type { Actor } from './order-store';

// One way to give money back, used by the kitchen (reject) and the admin
// portal (refund, cancel). The amount is reserved in the database first, so two
// staff refunding at once can never refund more than was paid. The payment's
// refunded total is still only set from the provider's verified webhook event
// (the simulator hands its event back straight away).

export type RefundOutcome =
  /** Refunded. */
  | 'done'
  /** Sent to Stripe, which confirms by webhook. */
  | 'pending'
  /** Could not be sent; a manager has been asked to sort it out. */
  | 'needs_review'
  /** Nothing to refund: never paid, or already refunded. */
  | 'none';

export interface RefundResult {
  outcome: RefundOutcome;
  refundId: string | null;
  amountPence: number;
}

/**
 * Refunds `amountPence` (or everything left, when null) on an order's card
 * payment. Throws RefundError when the order has no payment or the amount is
 * more than is left.
 */
export async function refundOrder(
  deps: OrderDeps,
  orderId: string,
  amountPence: number | null,
  reason: string,
  actor: Actor,
): Promise<RefundResult> {
  const ticket = await deps.orders.requestRefund(orderId, amountPence, reason, actor);
  if (!ticket) return { outcome: 'none', refundId: null, amountPence: 0 };

  try {
    if (!deps.payments || deps.payments.name !== ticket.provider) {
      throw new Error('the provider that took this payment is not configured');
    }
    const event = await deps.payments.refundPayment({
      ref: ticket.ref,
      amountPence: ticket.amountPence,
      refundedAfterPence: ticket.refundedAfterPence,
      idempotencyKey: `refund-${ticket.refundId}`,
    });
    await deps.orders.finishRefund(ticket.refundId, true, null);
    if (event) {
      await deps.orders.recordPaymentEvent(event);
      return { outcome: 'done', refundId: ticket.refundId, amountPence: ticket.amountPence };
    }
    return { outcome: 'pending', refundId: ticket.refundId, amountPence: ticket.amountPence };
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 200) : 'unknown';
    await deps.orders.finishRefund(ticket.refundId, false, detail).catch(() => {});
    await deps.orders
      .enqueueJob('payment_review', {
        order_id: orderId,
        reason: 'refund_failed',
        detail,
        amount_pence: ticket.amountPence,
      })
      .catch(() => {});
    return { outcome: 'needs_review', refundId: ticket.refundId, amountPence: ticket.amountPence };
  }
}
