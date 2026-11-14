import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Role } from '@mp/types';
import {
  adminPromotionSchema,
  checkoutResultSchema,
  orderViewSchema,
  pricedBasketSchema,
  type SavePromotionInput,
} from '@mp/validation';
import { createApp } from './app';
import { fakeAdminStore } from './admin-fixtures';
import type { Deps } from './deps';
import { renderOrderConfirmation } from './emails/order-confirmation';
import { IDS, fakeMenuStore } from './menu-fixtures';
import { SPECIAL_LINE, SPECIAL_LINE_TOTAL, fakeOrderDeps } from './order-fixtures';
import { fakePromotionAdmin, makePromotion } from './promotion-fixtures';

function setup() {
  const fake = fakeOrderDeps();
  const admin = fakePromotionAdmin();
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
    promotions: admin,
    adminStore: fakeAdminStore(),
    cronSecret: null,
  };
  return { app: createApp(() => deps), fake, admin };
}
type Ctx = ReturnType<typeof setup>;

const tenPercent = (over: Parameters<typeof makePromotion>[1] = {}) =>
  makePromotion(
    { type: 'percent_off', percent: 10, scope: { kind: 'order' }, maxDiscountPence: null },
    { name: '10% off', ...over },
  );

function send(
  ctx: Ctx,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return ctx.app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function price(ctx: Ctx, extra: Record<string, unknown> = {}, auth?: string) {
  const res = await send(
    ctx,
    'POST',
    '/v1/basket/price',
    { lines: [SPECIAL_LINE], fulfilment: 'collection', ...extra },
    auth ? { Authorization: `Bearer ${auth}` } : {},
  );
  expect(res.status).toBe(200);
  return pricedBasketSchema.parse(await res.json());
}

const checkoutBody = (expectedTotalPence: number, over: Record<string, unknown> = {}) => ({
  lines: [SPECIAL_LINE],
  fulfilment: 'collection',
  scheduledFor: null,
  customer: { name: 'Alice Example', email: 'alice@example.test', phone: '07700 900123' },
  notes: '',
  tipPence: 0,
  allergenAcknowledged: true,
  expectedTotalPence,
  paymentMethod: 'card',
  ...over,
});

function checkout(ctx: Ctx, body: unknown, headers: Record<string, string> = {}) {
  return send(ctx, 'POST', '/v1/checkout', body, { 'Idempotency-Key': randomUUID(), ...headers });
}

describe('offers in basket pricing', () => {
  it('applies a live automatic offer and shows it', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(tenPercent());
    const basket = await price(ctx);
    expect(basket.discountPence).toBe(195); // 10% of £19.49, rounded
    expect(basket.totalPence).toBe(SPECIAL_LINE_TOTAL - 195);
    expect(basket.appliedPromotions).toEqual([
      expect.objectContaining({ name: '10% off', discountPence: 195, code: null }),
    ]);
    expect(basket.lines[0]!.discountPence).toBe(195);
    // VAT is on what is actually paid.
    expect(basket.vatPence).toBe(Math.round((SPECIAL_LINE_TOTAL - 195) / 6));
    expect(basket.promoCode).toBeNull();
  });

  it('applies a code-only offer only with its code, in any case', async () => {
    const ctx = setup();
    const coded = tenPercent({ autoApply: false });
    ctx.fake.promotions.push(coded);
    ctx.fake.codes.set('PIZZA10', { promotionId: coded.id, maxRedemptions: null });
    expect((await price(ctx)).discountPence).toBe(0);
    const withCode = await price(ctx, { promoCode: ' pizza10 ' });
    expect(withCode.discountPence).toBe(195);
    expect(withCode.promoCode).toEqual({
      code: 'PIZZA10',
      status: 'applied',
      message: 'Code applied.',
    });
    expect(withCode.appliedPromotions[0]!.code).toBe('PIZZA10');
  });

  it('says plainly when a code is unknown, belongs to a switched-off offer, or is used up', async () => {
    const ctx = setup();
    expect((await price(ctx, { promoCode: 'NOPE' })).promoCode).toMatchObject({
      status: 'invalid',
    });

    ctx.fake.codes.set('OLD', { promotionId: randomUUID(), maxRedemptions: null });
    expect((await price(ctx, { promoCode: 'OLD' })).promoCode).toMatchObject({ status: 'invalid' });

    const coded = tenPercent({ autoApply: false });
    ctx.fake.promotions.push(coded);
    ctx.fake.codes.set('ONCE', { promotionId: coded.id, maxRedemptions: 1 });
    const first = await price(ctx, { promoCode: 'ONCE' });
    const res = await checkout(ctx, checkoutBody(first.totalPence, { promoCode: 'ONCE' }));
    expect(res.status).toBe(201);
    expect((await price(ctx, { promoCode: 'ONCE' })).promoCode).toEqual({
      code: 'ONCE',
      status: 'invalid',
      message: 'That code has already been used.',
    });
  });

  it('says when a valid code does not apply to this basket', async () => {
    const ctx = setup();
    const bigSpend = tenPercent({ autoApply: false, conditions: { minSubtotalPence: 5000 } });
    ctx.fake.promotions.push(bigSpend);
    ctx.fake.codes.set('BIG', { promotionId: bigSpend.id, maxRedemptions: null });
    const basket = await price(ctx, { promoCode: 'BIG' });
    expect(basket.promoCode).toMatchObject({ status: 'not_applicable' });
    expect(basket.discountPence).toBe(0);
  });

  it('gives a first-order offer only to a signed-in customer with no previous orders', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(tenPercent({ conditions: { customer: 'first_order' } }));
    expect((await price(ctx)).discountPence).toBe(0); // guest: unknown, so not shown
    expect((await price(ctx, {}, 'customer:new-1')).discountPence).toBe(195);
  });

  it('waives the delivery fee with a free-delivery offer', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(
      makePromotion(
        { type: 'free_delivery' },
        { name: 'Free delivery over £15', conditions: { minSubtotalPence: 1500 } },
      ),
    );
    const basket = await price(ctx, { fulfilment: 'delivery', postcode: 'ME14 1AA' });
    expect(basket).toMatchObject({
      deliveryFeePence: 0,
      totalPence: SPECIAL_LINE_TOTAL,
      discountPence: 0,
    });
    expect(basket.appliedPromotions[0]).toMatchObject({ freeDelivery: true });
  });
});

describe('offers at checkout', () => {
  it('charges the discounted total and records the offer on the order', async () => {
    const ctx = setup();
    const offer = tenPercent();
    ctx.fake.promotions.push(offer);
    const basket = await price(ctx);
    const res = await checkout(ctx, checkoutBody(basket.totalPence));
    expect(res.status).toBe(201);
    const result = checkoutResultSchema.parse(await res.json());
    expect(result.totalPence).toBe(SPECIAL_LINE_TOTAL - 195);

    const stored = ctx.fake.orders.get(result.orderId)!.input;
    expect(stored).toMatchObject({ subtotalPence: SPECIAL_LINE_TOTAL, discountPence: 195 });
    expect(stored.promotions).toEqual([
      { promotionId: offer.id, code: null, discountPence: 195, deliveryWaivedPence: 0 },
    ]);
    expect(stored.items[0]!.discountPence).toBe(195);

    const view = orderViewSchema.parse(
      await (
        await ctx.app.request(`/v1/orders/${result.orderId}`, {
          headers: { 'X-Order-Token': result.orderToken! },
        })
      ).json(),
    );
    expect(view.promotions).toEqual([{ name: '10% off', discountPence: 195 }]);
  });

  it('records the fee waived by free delivery', async () => {
    const ctx = setup();
    const offer = makePromotion({ type: 'free_delivery' });
    ctx.fake.promotions.push(offer);
    const address = { line1: '1 High St', line2: '', town: 'Maidstone', postcode: 'ME14 1AA' };
    const res = await checkout(
      ctx,
      checkoutBody(SPECIAL_LINE_TOTAL, { fulfilment: 'delivery', address }),
    );
    expect(res.status).toBe(201);
    const { orderId } = checkoutResultSchema.parse(await res.json());
    expect(ctx.fake.orders.get(orderId)!.input).toMatchObject({
      deliveryFeePence: 0,
      promotions: [{ promotionId: offer.id, deliveryWaivedPence: 250, discountPence: 0 }],
    });
  });

  it('refuses checkout with a code that is not valid', async () => {
    const ctx = setup();
    const res = await checkout(ctx, checkoutBody(SPECIAL_LINE_TOTAL, { promoCode: 'NOPE' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: 'promo_invalid' } });
    expect(ctx.fake.orders.size).toBe(0);
  });

  it('refuses when the customer saw a total without an offer that now applies', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(tenPercent());
    const res = await checkout(ctx, checkoutBody(SPECIAL_LINE_TOTAL));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: 'price_changed' },
      basket: { totalPence: SPECIAL_LINE_TOTAL - 195 },
    });
  });

  it('applies the per-customer limit by email, so a guest cannot repeat a one-off offer', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(tenPercent({ usage: { maxPerCustomer: 1 } }));
    const discounted = SPECIAL_LINE_TOTAL - 195;
    expect((await checkout(ctx, checkoutBody(discounted))).status).toBe(201);
    // Same email, different capitalisation: the offer no longer applies.
    const again = await checkout(
      ctx,
      checkoutBody(discounted, {
        customer: { name: 'Al', email: 'ALICE@example.test', phone: '07700 900123' },
      }),
    );
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ basket: { discountPence: 0 } });
    // Someone else still gets it.
    const other = await checkout(
      ctx,
      checkoutBody(discounted, {
        customer: { name: 'Bob', email: 'bob@example.test', phone: '07700 900124' },
      }),
    );
    expect(other.status).toBe(201);
  });

  it('answers clearly when the last use of an offer goes while the customer is paying', async () => {
    const ctx = setup();
    const offer = tenPercent({ usage: { maxRedemptions: 1 } });
    ctx.fake.promotions.push(offer);
    const discounted = SPECIAL_LINE_TOTAL - 195;
    // Make the stored usage lag behind: the order store re-checks as it saves.
    const realUsage = ctx.fake.store.promotionUsage.bind(ctx.fake.store);
    ctx.fake.store.promotionUsage = async () => new Map();
    expect((await checkout(ctx, checkoutBody(discounted))).status).toBe(201);
    const late = await checkout(
      ctx,
      checkoutBody(discounted, {
        customer: { name: 'Bob', email: 'bob@example.test', phone: '07700 900124' },
      }),
    );
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: 'promotion_unavailable' } });
    ctx.fake.store.promotionUsage = realUsage;
  });

  it('frees a use when the order using it is cancelled', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(tenPercent({ usage: { maxRedemptions: 1 } }));
    const discounted = SPECIAL_LINE_TOTAL - 195;
    const first = checkoutResultSchema.parse(
      await (await checkout(ctx, checkoutBody(discounted))).json(),
    );
    await ctx.fake.store.cancelUnpaid(first.orderId, 'test');
    const second = await checkout(
      ctx,
      checkoutBody(discounted, {
        customer: { name: 'Bob', email: 'bob@example.test', phone: '07700 900124' },
      }),
    );
    expect(second.status).toBe(201);
  });
});

describe('GET /v1/promotions', () => {
  it('lists automatic offers with whether they are on right now, and never code-only ones', async () => {
    const ctx = setup();
    ctx.fake.promotions.push(
      tenPercent({ name: 'Always' }),
      tenPercent({ name: 'Tuesdays', conditions: { daysOfWeek: [2] } }),
      tenPercent({ name: 'Secret', autoApply: false }),
      tenPercent({ name: 'Over', conditions: { endsAt: '2026-11-01T00:00:00Z' } }),
    );
    const res = await ctx.app.request('/v1/promotions');
    const list = (await res.json()) as Array<{ name: string; liveNow: boolean }>;
    expect(list.map((p) => [p.name, p.liveNow])).toEqual([
      ['Always', true],
      ['Tuesdays', false], // 14 November 2026 is a Saturday
    ]);
  });
});

describe('admin promotion routes', () => {
  const valid: SavePromotionInput = {
    name: 'Tuesday 2 for 1',
    description: 'Second pizza free on Tuesdays',
    status: 'draft',
    priority: 10,
    stackingGroup: 'default',
    exclusive: false,
    autoApply: true,
    rules: {
      conditions: {
        startsAt: null,
        endsAt: null,
        daysOfWeek: [2],
        timeFrom: null,
        timeTo: null,
        fulfilment: null,
        channels: [],
        minSubtotalPence: 0,
        customer: 'anyone',
      },
      reward: {
        type: 'buy_x_get_y',
        buy: 1,
        get: 1,
        discountPercent: 100,
        scope: { kind: 'categories', categoryIds: [IDS.pizzas] },
      },
      usage: { maxRedemptions: null, maxPerCustomer: null },
    },
    banner: { show: true, headline: '2 for 1 Tuesdays', body: '' },
    codes: [],
  };
  const as = (role: string) => ({ Authorization: `Bearer ${role}` });

  it('refuse anonymous callers, customers and kitchen staff', async () => {
    const ctx = setup();
    const id = randomUUID();
    const routes: Array<[string, string, unknown?]> = [
      ['GET', '/v1/admin/promotions'],
      ['POST', '/v1/admin/promotions', valid],
      ['PUT', `/v1/admin/promotions/${id}`, valid],
      ['PATCH', `/v1/admin/promotions/${id}/status`, { status: 'active' }],
      ['DELETE', `/v1/admin/promotions/${id}`],
    ];
    for (const [method, path, body] of routes) {
      expect((await send(ctx, method, path, body)).status).toBe(401);
      expect((await send(ctx, method, path, body, as('customer:c'))).status).toBe(403);
      expect((await send(ctx, method, path, body, as('kitchen:k'))).status).toBe(403);
    }
    expect(ctx.admin.calls).toEqual([]);
  });

  it('lets a manager create, list, switch on, edit and delete, acting with their own token', async () => {
    const ctx = setup();
    const created = await send(ctx, 'POST', '/v1/admin/promotions', valid, as('manager:m1'));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const list = await send(ctx, 'GET', '/v1/admin/promotions', undefined, as('manager:m1'));
    expect(list.headers.get('cache-control')).toBe('no-store');
    const parsed = adminPromotionSchema.array().parse(await list.json());
    expect(parsed[0]).toMatchObject({ name: 'Tuesday 2 for 1', status: 'draft' });

    expect(
      (
        await send(
          ctx,
          'PATCH',
          `/v1/admin/promotions/${id}/status`,
          { status: 'active' },
          as('manager:m1'),
        )
      ).status,
    ).toBe(200);
    expect(ctx.admin.items.get(id)!.status).toBe('active');
    expect(
      (
        await send(
          ctx,
          'PUT',
          `/v1/admin/promotions/${id}`,
          { ...valid, name: 'Renamed' },
          as('manager:m1'),
        )
      ).status,
    ).toBe(200);
    expect(
      (await send(ctx, 'DELETE', `/v1/admin/promotions/${id}`, undefined, as('manager:m1'))).status,
    ).toBe(200);
    expect(new Set(ctx.admin.calls.map((c) => c.token))).toEqual(new Set(['manager:m1']));
  });

  it.each([
    ['no name', { name: '' }],
    ['a code-only offer without codes', { autoApply: false, codes: [] }],
    ['a badly formed code', { codes: [{ code: 'no spaces!', maxRedemptions: null }] }],
    [
      'the same code twice',
      {
        codes: [
          { code: 'A1B', maxRedemptions: 1 },
          { code: 'a1b', maxRedemptions: 1 },
        ],
      },
    ],
    ['a banner without a headline', { banner: { show: true, headline: '', body: '' } }],
    [
      'a start time without an end time',
      { rules: { ...valid.rules, conditions: { ...valid.rules.conditions, timeFrom: '16:00' } } },
    ],
    [
      'an end before the start',
      {
        rules: {
          ...valid.rules,
          conditions: {
            ...valid.rules.conditions,
            startsAt: '2026-12-01T00:00:00Z',
            endsAt: '2026-11-01T00:00:00Z',
          },
        },
      },
    ],
    [
      'a percentage over 100',
      {
        rules: {
          ...valid.rules,
          reward: {
            type: 'percent_off',
            percent: 150,
            scope: { kind: 'order' },
            maxDiscountPence: null,
          },
        },
      },
    ],
    [
      'a fractional amount',
      {
        rules: {
          ...valid.rules,
          reward: { type: 'amount_off', amountPence: 2.5, scope: { kind: 'order' } },
        },
      },
    ],
    ['an unknown reward type', { rules: { ...valid.rules, reward: { type: 'everything_free' } } }],
    [
      'a bundle with no slots',
      { rules: { ...valid.rules, reward: { type: 'bundle_price', pricePence: 2000, slots: [] } } },
    ],
  ])('rejects %s before touching the database', async (_name, over) => {
    const ctx = setup();
    const res = await send(
      ctx,
      'POST',
      '/v1/admin/promotions',
      { ...valid, ...over },
      as('manager:m1'),
    );
    expect(res.status).toBe(400);
    expect(ctx.admin.calls).toEqual([]);
  });

  it('reports a code clash and an unknown promotion', async () => {
    const ctx = setup();
    const clash = await send(
      ctx,
      'POST',
      '/v1/admin/promotions',
      { ...valid, codes: [{ code: 'TAKEN', maxRedemptions: null }] },
      as('admin:a1'),
    );
    expect(clash.status).toBe(409);
    const missing = await send(
      ctx,
      'PATCH',
      `/v1/admin/promotions/${randomUUID()}/status`,
      { status: 'paused' },
      as('admin:a1'),
    );
    expect(missing.status).toBe(404);
  });
});

describe('confirmation email with an offer', () => {
  it('shows each offer and the discount', () => {
    const email = renderOrderConfirmation(
      {
        id: '00000000-0000-4000-8000-000000000001',
        orderNumber: 9,
        status: 'RECEIVED',
        fulfilment: 'collection',
        createdAt: '2026-11-14T18:00:00Z',
        scheduledFor: null,
        estimatedReadyAt: '2026-11-14T18:20:00Z',
        paidAt: '2026-11-14T18:01:00Z',
        customerName: 'Al',
        address: null,
        notes: '',
        items: [],
        subtotalPence: 2000,
        discountPence: 200,
        promotions: [{ name: '10% <off>', discountPence: 200 }],
        deliveryFeePence: 0,
        tipPence: 0,
        vatPence: 300,
        totalPence: 1800,
        timeline: [],
      },
      {
        trackingUrl: 'https://shop.test/x',
        shopName: 'Maidstone Pizza',
        timezone: 'Europe/London',
      },
    );
    expect(email.text).toContain('10% <off>: -£2.00');
    expect(email.html).toContain('10% &lt;off&gt;');
    expect(email.html).not.toContain('<off>');
  });
});
