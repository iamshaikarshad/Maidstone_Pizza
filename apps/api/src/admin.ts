import { localDate, shopStatus, zonedTimeToUtc } from '@mp/pricing';
import { canTransition } from '@mp/types';
import type {
  AdminOrderDetail,
  AdminOrderList,
  AdminOrderQuery,
  Dashboard,
  SalesDay,
  SalesReport,
} from '@mp/validation';
import { ORDER_STATUS_VALUES } from '@mp/validation';
import type { AdminStore, SalesReportRow } from './admin-store';
import { ORDERS_PAGE_SIZE } from './admin-store';
import type { OrderDeps } from './checkout';
import type { AuthUser } from './deps';
import { notifyCustomer } from './kitchen';
import { ACTIVE_KITCHEN_STATUSES, OrderActionError, RefundError } from './order-store';
import { refundOrder, type RefundOutcome } from './refunds';

// What managers can do to orders from the admin portal, plus the dashboard and
// report figures. The database guard still has the final word on every move.

/**
 * Moves a manager may make by hand, for example to finish an order the kitchen
 * forgot to complete. Accepting and rejecting belong to the kitchen screen;
 * cancelling and refunding have their own actions because they move money.
 */
export const MANAGER_MOVES = [
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COLLECTED',
  'COMPLETED',
] as const satisfies ReadonlyArray<AdminOrderDetail['status']>;

const actorOf = (user: AuthUser) => ({ id: user.id, role: user.role });

/** The UTC instants covering shop-local dates `from` to `to`, inclusive. */
export function localDayRange(
  from: string | undefined,
  to: string | undefined,
  timeZone: string,
): { fromUtc?: Date; toUtc?: Date } {
  const start = (date: string, plusDays = 0) => {
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    return zonedTimeToUtc(y, m, d + plusDays, 0, 0, timeZone);
  };
  return {
    fromUtc: from ? start(from) : undefined,
    toUtc: to ? start(to, 1) : undefined,
  };
}

export async function listAdminOrders(
  deps: OrderDeps,
  store: AdminStore,
  query: AdminOrderQuery,
): Promise<AdminOrderList> {
  const config = await deps.orders.getShopConfig();
  const known: readonly string[] = ORDER_STATUS_VALUES;
  const statuses = (query.status ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => known.includes(s));
  const { orders, total } = await store.listOrders({
    q: query.q,
    statuses,
    ...localDayRange(query.from, query.to, config.timezone),
    // A search or an explicit status filter shows unpaid orders too, so staff
    // can find a customer whose payment did not go through.
    includeUnpaid: Boolean(query.q?.trim()) || statuses.length > 0,
    page: query.page,
  });
  return { orders, total, page: query.page, pageSize: ORDERS_PAGE_SIZE };
}

export async function adminOrderDetail(
  store: AdminStore,
  id: string,
): Promise<AdminOrderDetail | null> {
  const order = await store.getOrderDetail(id);
  if (!order) return null;
  return {
    ...order,
    allowedMoves: MANAGER_MOVES.filter((to) => canTransition(order.status, to, order.fulfilment)),
    canCancel: canTransition(order.status, 'CANCELLED', order.fulfilment),
  };
}

export async function moveOrderAsManager(
  deps: OrderDeps,
  orderId: string,
  to: AdminOrderDetail['status'],
  user: AuthUser,
): Promise<void> {
  if (!(MANAGER_MOVES as readonly string[]).includes(to)) {
    throw new OrderActionError(
      'invalid',
      'Use the kitchen screen to accept or reject, and the cancel or refund buttons to give money back.',
    );
  }
  await deps.orders.transitionOrder(orderId, to, actorOf(user), 'admin portal');
}

/** Cancels an order and refunds whatever was paid. */
export async function cancelOrderAsManager(
  deps: OrderDeps,
  orderId: string,
  reason: string,
  user: AuthUser,
): Promise<{ refund: RefundOutcome }> {
  const before = await deps.orders.getOrder(orderId);
  if (!before) throw new OrderActionError('not_found', 'Order not found.');
  const actor = actorOf(user);
  await deps.orders.transitionOrder(orderId, 'CANCELLED', actor, reason);

  let refund: RefundOutcome = 'none';
  let refundPence = 0;
  if (before.view.paidAt) {
    try {
      const result = await refundOrder(deps, orderId, null, `Cancelled: ${reason}`, actor);
      refund = result.outcome;
      refundPence = result.amountPence;
    } catch (error) {
      if (!(error instanceof RefundError)) throw error;
    }
    await notifyCustomer(deps, {
      order_id: orderId,
      status: 'CANCELLED',
      reason,
      refund_pence: refund === 'needs_review' ? null : refundPence,
    });
  }
  return { refund };
}

/** A full or part refund. The order stays where it is unless fully refunded. */
export async function refundAsManager(
  deps: OrderDeps,
  orderId: string,
  amountPence: number | null,
  reason: string,
  user: AuthUser,
): Promise<{ refund: RefundOutcome }> {
  const order = await deps.orders.getOrder(orderId);
  if (!order) throw new OrderActionError('not_found', 'Order not found.');
  // A new order the kitchen has not accepted cannot be marked refunded, so a
  // full refund would leave it on the kitchen screen to be made anyway.
  if (order.view.status === 'RECEIVED') {
    throw new OrderActionError(
      'invalid',
      'The kitchen has not accepted this order yet. Cancel it instead: that refunds the customer in full.',
    );
  }
  const result = await refundOrder(deps, orderId, amountPence, reason, actorOf(user));
  if (result.outcome === 'done' || result.outcome === 'pending') {
    await notifyCustomer(deps, {
      order_id: orderId,
      status: 'REFUNDED',
      reason,
      refund_pence: result.amountPence,
      refund_id: result.refundId,
    });
  }
  return { refund: result.outcome };
}

// ---- reports -----------------------------------------------------------------------

const DAY_FIELDS = [
  'orders',
  'refundedOrders',
  'grossPence',
  'foodPence',
  'discountPence',
  'deliveryPence',
  'tipPence',
  'vatPence',
  'refundedPence',
  'vatRefundedPence',
] as const;

const SNAKE: Record<(typeof DAY_FIELDS)[number], string> = {
  orders: 'orders',
  refundedOrders: 'refunded_orders',
  grossPence: 'gross_pence',
  foodPence: 'food_pence',
  discountPence: 'discount_pence',
  deliveryPence: 'delivery_pence',
  tipPence: 'tip_pence',
  vatPence: 'vat_pence',
  refundedPence: 'refunded_pence',
  vatRefundedPence: 'vat_refunded_pence',
};

type DayTotals = Omit<SalesDay, 'day'>;

const emptyTotals = (): DayTotals => Object.fromEntries(DAY_FIELDS.map((f) => [f, 0])) as DayTotals;

export function toSalesReport(row: SalesReportRow): SalesReport {
  const days: SalesDay[] = row.days.map((d) => {
    const day = { day: String(d.day) } as SalesDay;
    for (const field of DAY_FIELDS) day[field] = Number(d[SNAKE[field]] ?? 0);
    return day;
  });
  const totals = emptyTotals();
  for (const day of days) for (const field of DAY_FIELDS) totals[field] += day[field];
  return {
    from: String(row.from),
    to: String(row.to),
    days,
    totals,
    topItems: row.topItems.map((i) => ({
      name: i.name,
      quantity: Number(i.quantity),
      revenuePence: Number(i.revenue_pence),
    })),
    byKind: row.byKind.map((k) => ({
      fulfilment: k.fulfilment as SalesReport['byKind'][number]['fulfilment'],
      channel: k.channel as SalesReport['byKind'][number]['channel'],
      orders: Number(k.orders),
      netPence: Number(k.net_pence),
    })),
    byHour: row.byHour.map((h) => ({ hour: Number(h.hour), orders: Number(h.orders) })),
    promotions: (row.promotions ?? []).map((p) => ({
      name: p.name,
      uses: Number(p.uses),
      discountPence: Number(p.discount_pence),
    })),
  };
}

export async function dashboard(deps: OrderDeps, store: AdminStore): Promise<Dashboard> {
  const config = await deps.orders.getShopConfig();
  const now = deps.now();
  const today = localDate(now, config.timezone);
  const [report, live, waiting, reviews] = await Promise.all([
    store.salesReport(today, today),
    store.countOrders([...ACTIVE_KITCHEN_STATUSES]),
    store.countOrders(['RECEIVED']),
    store.listReviews(),
  ]);
  const status = shopStatus(
    {
      timezone: config.timezone,
      hours: config.hours,
      closures: config.closures,
      orderingPaused: config.orderingPaused,
    },
    now,
  );
  return {
    today: toSalesReport(report).totals,
    liveOrders: live,
    awaitingAcceptance: waiting,
    toReview: reviews.payments.length + reviews.failedJobs.length,
    orderingPaused: config.orderingPaused,
    busyMode: config.busyMode,
    shopOpen: status.isOpen,
  };
}
