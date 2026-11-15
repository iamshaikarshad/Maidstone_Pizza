import type { KitchenBoard, KitchenOrder } from '@mp/validation';
import { processJobs, queuePush, type OrderDeps } from './checkout';
import type { PushStatus } from './emails/push-messages';
import type { AuthUser } from './deps';
import { RefundError, type Actor } from './order-store';
import { refundOrder, type RefundOutcome } from './refunds';

// What the kitchen screen can do. The routes check the staff role; the
// database's guard trigger has the final say on which moves are legal.

/** Finished tickets stay on the board's history for this long. */
const HISTORY_HOURS = 3;
/** A booked order starts cooking this many minutes (plus prep time) before it is due. */
const START_EARLY_MINUTES = 10;

const actorOf = (user: AuthUser): Actor => ({ id: user.id, role: user.role });

/**
 * Queues a customer email (and an app notification for app orders) and tries
 * to send them now. Never fails the kitchen's action.
 */
export async function notifyCustomer(deps: OrderDeps, payload: Record<string, unknown>) {
  try {
    await deps.orders.enqueueJob('order_status_email', payload);
    await queuePush(deps, String(payload.order_id), payload.status as PushStatus, {
      refund_pence: typeof payload.refund_pence === 'number' ? payload.refund_pence : null,
    });
    await processJobs(deps);
  } catch {
    // The job, if queued, is retried by the scheduled job runner.
  }
}

export async function kitchenBoard(deps: OrderDeps): Promise<KitchenBoard> {
  const now = deps.now();
  const orders = await deps.orders.listKitchenOrders(
    new Date(now.getTime() - HISTORY_HOURS * 3_600_000),
  );
  return { serverTime: now.toISOString(), orders };
}

/**
 * Accepts a new order with a preparation time. Cooking starts straight away
 * unless the order is booked for later, in which case it waits as "accepted".
 */
export async function acceptOrder(
  deps: OrderDeps,
  orderId: string,
  prepMinutes: number,
  user: AuthUser,
): Promise<void> {
  const actor = actorOf(user);
  await deps.orders.acceptOrder(orderId, prepMinutes, actor);

  const order = await deps.orders.getOrder(orderId);
  const bookedFor = order?.view.scheduledFor ? new Date(order.view.scheduledFor).getTime() : null;
  const startNow =
    bookedFor === null ||
    bookedFor - deps.now().getTime() <= (prepMinutes + START_EARLY_MINUTES) * 60_000;
  if (startNow) {
    await deps.orders.transitionOrder(orderId, 'PREPARING', actor, 'started on accept');
  }
  await notifyCustomer(deps, { order_id: orderId, status: 'ACCEPTED' });
}

/**
 * Rejects a new order and refunds it in full. If the refund cannot be made
 * automatically, it is queued for a manager so the customer is not forgotten.
 */
export async function rejectOrder(
  deps: OrderDeps,
  orderId: string,
  reason: string,
  user: AuthUser,
): Promise<{ refund: 'done' | 'pending' | 'needs_review' | 'none' }> {
  const actor = actorOf(user);
  await deps.orders.rejectOrder(orderId, reason, actor);

  let refund: RefundOutcome = 'none';
  try {
    refund = (await refundOrder(deps, orderId, null, `Rejected: ${reason}`, actor)).outcome;
  } catch (error) {
    // No card payment (for example a cash order): nothing to give back.
    if (!(error instanceof RefundError)) throw error;
  }

  await notifyCustomer(deps, { order_id: orderId, status: 'REJECTED', reason });
  return { refund };
}

export type KitchenNextStatus =
  'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COLLECTED' | 'COMPLETED';

export async function moveOrder(
  deps: OrderDeps,
  orderId: string,
  to: KitchenNextStatus,
  user: AuthUser,
): Promise<void> {
  await deps.orders.transitionOrder(orderId, to, actorOf(user), 'kitchen screen');

  if (to === 'OUT_FOR_DELIVERY') {
    await notifyCustomer(deps, { order_id: orderId, status: 'OUT_FOR_DELIVERY' });
  } else if (to === 'READY') {
    const order = await deps.orders.getOrder(orderId);
    if (order?.view.fulfilment === 'collection') {
      await notifyCustomer(deps, { order_id: orderId, status: 'READY' });
    }
  }
}

// ---- ticket printing ------------------------------------------------------------

/**
 * A kitchen ticket printer. Nothing is connected yet; a network (ESC/POS) or
 * print-service implementation can be added here without touching the screen.
 */
export interface TicketPrinter {
  readonly name: string;
  /** False when no printer is connected. */
  readonly available: boolean;
  print(order: KitchenOrder): Promise<void>;
}

export const noPrinter: TicketPrinter = {
  name: 'none',
  available: false,
  async print() {
    // TODO(credentials): add an ESC/POS network or print-service implementation
    // once the shop has a printer and its connection details.
  },
};
