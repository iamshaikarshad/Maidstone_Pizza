import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Role } from '@mp/types';
import {
  adminOrderDetailSchema,
  adminOrderListSchema,
  checkoutResultSchema,
  customerDetailSchema,
  customerListSchema,
  dashboardSchema,
  reviewListSchema,
  salesReportSchema,
  shopConfigurationSchema,
  type CheckoutResult,
} from '@mp/validation';
import { fakeAdminStore } from './admin-fixtures';
import { localDayRange } from './admin';
import { createApp } from './app';
import type { Deps } from './deps';
import { fakeMenuStore } from './menu-fixtures';
import { OPEN_NOW, SPECIAL_LINE, SPECIAL_LINE_TOTAL, fakeOrderDeps } from './order-fixtures';
import { createSimulatorProvider } from './payments';
import { fakePromotionAdmin } from './promotion-fixtures';

function setup(options: Parameters<typeof fakeOrderDeps>[0] = {}) {
  const fake = fakeOrderDeps(options);
  const admin = fakeAdminStore(fake);
  const deps: Deps = {
    corsOrigins: ['https://shop.test'],
    verifyToken: async (token) => {
      const match = /^(customer|kitchen|manager|admin):(.+)$/.exec(token);
      return match
        ? { id: match[2]!, email: `${match[2]}@example.test`, role: match[1] as Role }
        : null;
    },
    pingDatabase: async () => true,
    menu: fakeMenuStore(),
    order: fake.deps,
    promotions: fakePromotionAdmin(),
    adminStore: admin,
    cronSecret: null,
  };
  return { app: createApp(() => deps), fake, admin };
}
type Ctx = ReturnType<typeof setup>;

const MANAGER = 'manager:boss-1';
const ADMIN = 'admin:owner-1';

function call(
  ctx: Ctx,
  method: string,
  path: string,
  body?: unknown,
  auth: string | null = MANAGER,
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = `Bearer ${auth}`;
  return ctx.app.request(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function placeOrder(
  ctx: Ctx,
  over: Record<string, unknown> = {},
  auth: string | null = null,
): Promise<{ res: Response; order: CheckoutResult | null }> {
  const res = await ctx.app.request('/v1/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: JSON.stringify({
      lines: [SPECIAL_LINE],
      fulfilment: 'collection',
      scheduledFor: null,
      customer: { name: 'Alice Example', email: 'alice@example.test', phone: '07700 900123' },
      notes: '',
      tipPence: 0,
      allergenAcknowledged: true,
      expectedTotalPence: SPECIAL_LINE_TOTAL,
      paymentMethod: 'card',
      ...over,
    }),
  });
  return {
    res,
    order: res.status === 201 ? checkoutResultSchema.parse(await res.json()) : null,
  };
}

async function paidOrder(ctx: Ctx, over: Record<string, unknown> = {}) {
  const { order } = await placeOrder(ctx, over);
  expect(order).not.toBeNull();
  const pay = await ctx.app.request(`/v1/dev/payments/${order!.orderId}/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Order-Token': order!.orderToken! },
    body: JSON.stringify({ outcome: 'succeeded' }),
  });
  expect(pay.status).toBe(200);
  return order!;
}

const errorCode = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

async function acceptOrder(ctx: Ctx, id: string) {
  const res = await call(
    ctx,
    'POST',
    `/v1/kitchen/orders/${id}/accept`,
    { prepMinutes: 15 },
    'kitchen:cook-1',
  );
  expect(res.status).toBe(200);
}

async function detail(ctx: Ctx, id: string) {
  const res = await call(ctx, 'GET', `/v1/admin/orders/${id}`);
  expect(res.status).toBe(200);
  return adminOrderDetailSchema.parse(await res.json());
}

describe('admin access', () => {
  it('is for managers and admins only', async () => {
    const ctx = setup();
    for (const auth of [null, 'customer:c-1', 'kitchen:cook-1']) {
      const res = await call(ctx, 'GET', '/v1/admin/orders', undefined, auth);
      expect(res.status).toBe(auth ? 403 : 401);
    }
    expect((await call(ctx, 'GET', '/v1/admin/orders')).status).toBe(200);
    expect((await call(ctx, 'GET', '/v1/admin/orders', undefined, ADMIN)).status).toBe(200);
  });

  it('keeps staff management for admins', async () => {
    const ctx = setup();
    expect((await call(ctx, 'GET', '/v1/admin/staff')).status).toBe(403);
    expect(
      (await call(ctx, 'PUT', '/v1/admin/staff', { email: 'x@example.test', role: 'admin' }))
        .status,
    ).toBe(403);
    expect((await call(ctx, 'GET', '/v1/admin/staff', undefined, ADMIN)).status).toBe(200);
  });
});

describe('orders', () => {
  it('lists paid orders, and finds unpaid ones by search', async () => {
    const ctx = setup();
    const paid = await paidOrder(ctx);
    const { order: unpaid } = await placeOrder(ctx, {
      customer: { name: 'Bob Unpaid', email: 'bob@example.test', phone: '07700 900124' },
    });

    const list = adminOrderListSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/orders')).json(),
    );
    expect(list.orders.map((o) => o.id)).toEqual([paid.orderId]);

    const found = adminOrderListSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/orders?q=bob')).json(),
    );
    expect(found.orders.map((o) => o.id)).toEqual([unpaid!.orderId]);

    const byNumber = adminOrderListSchema.parse(
      await (await call(ctx, 'GET', `/v1/admin/orders?q=%23${paid.orderNumber}`)).json(),
    );
    expect(byNumber.orders).toHaveLength(1);

    const byStatus = adminOrderListSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/orders?status=PENDING_PAYMENT,nonsense')).json(),
    );
    expect(byStatus.orders.map((o) => o.id)).toEqual([unpaid!.orderId]);
  });

  it('records orders placed in the app as app orders', async () => {
    const ctx = setup();
    const web = await paidOrder(ctx);
    const app = await paidOrder(ctx, { channel: 'app' });
    expect((await detail(ctx, web.orderId)).channel).toBe('web');
    expect((await detail(ctx, app.orderId)).channel).toBe('app');
  });

  it('shows contact details, payment and what can be done', async () => {
    const ctx = setup();
    const order = await paidOrder(ctx);
    const view = await detail(ctx, order.orderId);
    expect(view.customer).toMatchObject({ email: 'alice@example.test', phone: '07700 900123' });
    expect(view.payments).toHaveLength(1);
    expect(view.refundablePence).toBe(SPECIAL_LINE_TOTAL);
    expect(view.canCancel).toBe(true);
    // A new order is the kitchen's to accept: no manual moves yet.
    expect(view.allowedMoves).toEqual([]);
    expect((await call(ctx, 'GET', `/v1/admin/orders/${randomUUID()}`)).status).toBe(404);
  });

  it('refunds part of an order, then the rest', async () => {
    const ctx = setup();
    const order = await paidOrder(ctx);
    const base = `/v1/admin/orders/${order.orderId}`;

    // Not accepted yet: cancel instead.
    const early = await call(ctx, 'POST', `${base}/refund`, { amountPence: 500, reason: 'Late' });
    expect(early.status).toBe(400);
    expect(ctx.fake.refunds).toHaveLength(0);
    await acceptOrder(ctx, order.orderId);

    const part = await call(ctx, 'POST', `${base}/refund`, { amountPence: 500, reason: 'Late' });
    expect(await part.json()).toEqual({ refund: 'done' });
    let view = await detail(ctx, order.orderId);
    expect(view.status).toBe('PREPARING');
    expect(view.payments[0]).toMatchObject({ refundedPence: 500, status: 'partially_refunded' });
    expect(view.refundablePence).toBe(SPECIAL_LINE_TOTAL - 500);
    expect(ctx.fake.emails.at(-1)!.subject).toBe(
      `We have refunded £5.00 for order #${order.orderNumber}`,
    );

    const tooMuch = await call(ctx, 'POST', `${base}/refund`, {
      amountPence: SPECIAL_LINE_TOTAL,
      reason: 'Oops',
    });
    expect(tooMuch.status).toBe(409);
    expect(await errorCode(tooMuch)).toBe('too_much');

    const rest = await call(ctx, 'POST', `${base}/refund`, { amountPence: null, reason: 'Cold' });
    expect(await rest.json()).toEqual({ refund: 'done' });
    view = await detail(ctx, order.orderId);
    expect(view.status).toBe('REFUNDED');
    expect(view.refundablePence).toBe(0);
    expect(view.refunds.map((r) => r.amountPence)).toEqual([500, SPECIAL_LINE_TOTAL - 500]);
    // Each refund gets its own email.
    expect(ctx.fake.emails.filter((e) => e.subject.startsWith('We have refunded'))).toHaveLength(2);
  });

  it('cancels a paid order and refunds it in full', async () => {
    const ctx = setup();
    const order = await paidOrder(ctx);
    const res = await call(ctx, 'POST', `/v1/admin/orders/${order.orderId}/cancel`, {
      reason: 'Customer phoned to cancel',
    });
    expect(await res.json()).toEqual({ refund: 'done' });
    const view = await detail(ctx, order.orderId);
    expect(view.timeline.map((t) => t.status).slice(-2)).toEqual(['CANCELLED', 'REFUNDED']);
    const email = ctx.fake.emails.at(-1)!;
    expect(email.subject).toBe(`Your order #${order.orderNumber} has been cancelled`);
    expect(email.text).toContain('Customer phoned to cancel');
    expect(email.text).toContain('£19.49');
    // Cannot be cancelled twice.
    expect(
      (await call(ctx, 'POST', `/v1/admin/orders/${order.orderId}/cancel`, { reason: 'again' }))
        .status,
    ).toBe(409);
  });

  it('moves orders by hand only along the allowed path', async () => {
    const ctx = setup();
    const order = await paidOrder(ctx);
    const base = `/v1/admin/orders/${order.orderId}`;
    // Refunds and rejections are not plain moves.
    expect((await call(ctx, 'POST', `${base}/status`, { to: 'REFUNDED' })).status).toBe(400);
    expect((await call(ctx, 'POST', `${base}/status`, { to: 'COMPLETED' })).status).toBe(409);

    await acceptOrder(ctx, order.orderId);
    expect((await detail(ctx, order.orderId)).allowedMoves).toEqual(['READY']);
    expect((await call(ctx, 'POST', `${base}/status`, { to: 'READY' })).status).toBe(200);
    expect((await detail(ctx, order.orderId)).allowedMoves).toEqual(['COLLECTED']);
  });

  it('sends a failed refund to the review list, which a manager can clear', async () => {
    const broken = {
      ...createSimulatorProvider({ secret: 'test-simulator-secret', now: () => OPEN_NOW }),
      refundPayment: async () => {
        throw new Error('provider is down');
      },
    };
    const ctx = setup({ payments: broken });
    const order = await paidOrder(ctx);
    await acceptOrder(ctx, order.orderId);
    const res = await call(ctx, 'POST', `/v1/admin/orders/${order.orderId}/refund`, {
      amountPence: 300,
      reason: 'Missing dip',
    });
    expect(await res.json()).toEqual({ refund: 'needs_review' });
    // The failed attempt does not use up the amount.
    expect((await detail(ctx, order.orderId)).refundablePence).toBe(SPECIAL_LINE_TOTAL);

    const reviews = reviewListSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/reviews')).json(),
    );
    expect(reviews.payments).toHaveLength(1);
    expect(reviews.payments[0]).toMatchObject({
      reason: 'refund_failed',
      orderNumber: order.orderNumber,
    });

    const id = reviews.payments[0]!.id;
    expect((await call(ctx, 'POST', `/v1/admin/reviews/${id}/resolve`, { note: 'x' })).status).toBe(
      400,
    );
    expect(
      (await call(ctx, 'POST', `/v1/admin/reviews/${id}/resolve`, { note: 'Refunded by hand' }))
        .status,
    ).toBe(200);
    expect(
      (await call(ctx, 'POST', `/v1/admin/reviews/${id}/resolve`, { note: 'Refunded by hand' }))
        .status,
    ).toBe(404);
  });
});

describe('customers', () => {
  it('a blocked account cannot check out', async () => {
    const ctx = setup();
    const userId = '11111111-1111-4111-8111-111111111111';
    const block = await call(ctx, 'PUT', `/v1/admin/customers/${userId}/flags`, {
      blocked: true,
      notes: 'Chargebacks',
    });
    expect(block.status).toBe(200);
    const { res } = await placeOrder(ctx, {}, `customer:${userId}`);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe('account_blocked');
    // Guests and other accounts are unaffected.
    expect((await placeOrder(ctx)).res.status).toBe(201);
  });

  it('finds a customer and their orders by email', async () => {
    const ctx = setup();
    await paidOrder(ctx);
    const list = customerListSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/customers?q=alice')).json(),
    );
    expect(list.customers).toHaveLength(1);
    const res = await call(ctx, 'GET', '/v1/admin/customers/detail?email=alice%40example.test');
    expect(res.status).toBe(200);
    expect(customerDetailSchema.parse(await res.json()).stats.orders).toBe(1);
    expect(
      (await call(ctx, 'GET', '/v1/admin/customers/detail?email=nobody%40example.test')).status,
    ).toBe(404);
  });
});

describe('settings', () => {
  it('reads and saves settings, hours, closures and delivery areas', async () => {
    const ctx = setup();
    const config = shopConfigurationSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/settings')).json(),
    );
    const paused = { ...config.settings, orderingPaused: true, pausedMessage: 'Back at 6pm' };
    expect((await call(ctx, 'PUT', '/v1/admin/settings', paused)).status).toBe(200);
    expect(ctx.admin.settings.orderingPaused).toBe(true);

    const hours = config.hours.map((h) => (h.weekday === 1 ? { ...h, isClosed: true } : h));
    expect((await call(ctx, 'PUT', '/v1/admin/settings/hours', hours)).status).toBe(200);
    expect((await call(ctx, 'PUT', '/v1/admin/settings/hours', hours.slice(0, 6))).status).toBe(
      400,
    );

    expect(
      (
        await call(ctx, 'POST', '/v1/admin/settings/closures', {
          date: '2026-12-25',
          reason: 'Christmas',
        })
      ).status,
    ).toBe(200);
    expect((await call(ctx, 'DELETE', '/v1/admin/settings/closures/2026-12-25')).status).toBe(200);
    expect((await call(ctx, 'DELETE', '/v1/admin/settings/closures/2026-12-25')).status).toBe(404);

    const zone = {
      name: 'Town',
      postcodePrefixes: ['me14', 'ME15'],
      feePence: 250,
      minOrderPence: 1200,
      isActive: true,
      sortOrder: 0,
    };
    const created = await call(ctx, 'POST', '/v1/admin/settings/zones', zone);
    expect(created.status).toBe(201);
    expect(ctx.admin.zones[0]!.postcodePrefixes).toEqual(['ME14', 'ME15']);
    const bad = await call(ctx, 'POST', '/v1/admin/settings/zones', {
      ...zone,
      postcodePrefixes: ['ME14 1AA'],
    });
    expect(bad.status).toBe(400);
  });
});

describe('staff', () => {
  it('gives access only to existing accounts and keeps one admin', async () => {
    const ctx = setup();
    ctx.admin.accounts.set('owner@example.test', 'owner-1');
    ctx.admin.accounts.set('cook@example.test', 'cook-1');
    expect(
      (
        await call(
          ctx,
          'PUT',
          '/v1/admin/staff',
          { email: 'owner@example.test', role: 'admin' },
          ADMIN,
        )
      ).status,
    ).toBe(200);
    const missing = await call(
      ctx,
      'PUT',
      '/v1/admin/staff',
      { email: 'stranger@example.test', role: 'kitchen' },
      ADMIN,
    );
    expect(missing.status).toBe(404);
    expect(
      (
        await call(
          ctx,
          'PUT',
          '/v1/admin/staff',
          { email: 'Cook@Example.test', role: 'kitchen' },
          ADMIN,
        )
      ).status,
    ).toBe(200);
    const last = await call(
      ctx,
      'PUT',
      '/v1/admin/staff',
      { email: 'owner@example.test', role: null },
      ADMIN,
    );
    expect(last.status).toBe(409);
    expect(ctx.admin.staff.map((s) => s.role).sort()).toEqual(['admin', 'kitchen']);
  });
});

describe('reports and dashboard', () => {
  it('totals paid orders and refunds', async () => {
    const ctx = setup();
    const order = await paidOrder(ctx);
    await placeOrder(ctx); // unpaid: not counted
    await acceptOrder(ctx, order.orderId);
    await call(ctx, 'POST', `/v1/admin/orders/${order.orderId}/refund`, {
      amountPence: 449,
      reason: 'Late',
    });
    const res = await call(ctx, 'GET', '/v1/admin/reports/sales?from=2026-11-14&to=2026-11-14');
    const report = salesReportSchema.parse(await res.json());
    expect(report.totals).toMatchObject({
      orders: 1,
      grossPence: SPECIAL_LINE_TOTAL,
      refundedPence: 449,
      refundedOrders: 0,
    });
    expect(
      (await call(ctx, 'GET', '/v1/admin/reports/sales?from=2026-11-15&to=2026-11-14')).status,
    ).toBe(400);
  });

  it("shows today's figures and what needs attention", async () => {
    const ctx = setup();
    await paidOrder(ctx);
    const board = dashboardSchema.parse(
      await (await call(ctx, 'GET', '/v1/admin/dashboard')).json(),
    );
    expect(board).toMatchObject({
      liveOrders: 1,
      awaitingAcceptance: 1,
      toReview: 0,
      shopOpen: true,
    });
    expect(board.today.orders).toBe(1);
  });
});

describe('localDayRange', () => {
  it('covers whole shop-local days, across the clock change', () => {
    // British Summer Time: midnight is 23:00 UTC the day before.
    expect(localDayRange('2026-07-01', '2026-07-01', 'Europe/London')).toEqual({
      fromUtc: new Date('2026-06-30T23:00:00Z'),
      toUtc: new Date('2026-07-01T23:00:00Z'),
    });
    // The clocks go back on 25 October 2026: that day lasts 25 hours.
    const { fromUtc, toUtc } = localDayRange('2026-10-25', '2026-10-25', 'Europe/London');
    expect(toUtc!.getTime() - fromUtc!.getTime()).toBe(25 * 3_600_000);
  });
});
