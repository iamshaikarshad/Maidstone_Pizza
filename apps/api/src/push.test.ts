import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Role } from '@mp/types';
import { checkoutResultSchema } from '@mp/validation';
import { fakeAdminStore } from './admin-fixtures';
import { createApp } from './app';
import type { Deps } from './deps';
import { fakeMenuStore } from './menu-fixtures';
import { SPECIAL_LINE, SPECIAL_LINE_TOTAL, fakeOrderDeps } from './order-fixtures';
import { fakePromotionAdmin } from './promotion-fixtures';
import { EXPO_PUSH_URL, createExpoPushSender } from './push';

const TOKEN = 'ExponentPushToken[abcdefghij0123456789]';

function setup() {
  const fake = fakeOrderDeps();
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
    adminStore: fakeAdminStore(fake),
    cronSecret: null,
  };
  return { app: createApp(() => deps), fake };
}
type Ctx = ReturnType<typeof setup>;

async function order(ctx: Ctx, extra: Record<string, unknown>) {
  const res = await ctx.app.request('/v1/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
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
      ...extra,
    }),
  });
  return res;
}

async function paidAppOrder(ctx: Ctx) {
  const res = await order(ctx, { channel: 'app', pushToken: TOKEN });
  expect(res.status).toBe(201);
  const placed = checkoutResultSchema.parse(await res.json());
  const pay = await ctx.app.request(`/v1/dev/payments/${placed.orderId}/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Order-Token': placed.orderToken! },
    body: JSON.stringify({ outcome: 'succeeded' }),
  });
  expect(pay.status).toBe(200);
  return placed;
}

const kitchen = (ctx: Ctx, path: string, body: unknown) =>
  ctx.app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer kitchen:cook-1' },
    body: JSON.stringify(body),
  });

describe('app notifications', () => {
  it('tells the app when the order is paid and as the kitchen moves it on', async () => {
    const ctx = setup();
    const placed = await paidAppOrder(ctx);
    expect(ctx.fake.pushes.map((p) => p.title)).toEqual([`Order #${placed.orderNumber} received`]);
    expect(ctx.fake.pushes[0]).toMatchObject({ to: TOKEN, data: { orderId: placed.orderId } });

    await kitchen(ctx, `/v1/kitchen/orders/${placed.orderId}/accept`, { prepMinutes: 15 });
    await kitchen(ctx, `/v1/kitchen/orders/${placed.orderId}/status`, { to: 'READY' });
    expect(ctx.fake.pushes.map((p) => p.title)).toEqual([
      `Order #${placed.orderNumber} received`,
      `We are making order #${placed.orderNumber}`,
      `Order #${placed.orderNumber} is ready`,
    ]);
    // Lock screens are public: no address, phone or items in the text.
    for (const push of ctx.fake.pushes) {
      expect(JSON.stringify(push)).not.toMatch(/Alice|07700|Special/);
    }
  });

  it('stops sending once the phone says the app is gone', async () => {
    const ctx = setup();
    const placed = await paidAppOrder(ctx);
    ctx.fake.failNextPush('DeviceNotRegistered');
    await kitchen(ctx, `/v1/kitchen/orders/${placed.orderId}/accept`, { prepMinutes: 15 });
    expect(ctx.fake.pushTokens.has(placed.orderId)).toBe(false);
    await kitchen(ctx, `/v1/kitchen/orders/${placed.orderId}/status`, { to: 'READY' });
    expect(ctx.fake.pushes).toHaveLength(1);
  });

  it('queues nothing for website orders, and refuses a malformed token', async () => {
    const ctx = setup();
    expect((await order(ctx, {})).status).toBe(201);
    expect(ctx.fake.jobs.some((j) => j.kind === 'order_push')).toBe(false);
    expect((await order(ctx, { pushToken: 'https://example.test/hook' })).status).toBe(400);
  });
});

describe('Expo push sender', () => {
  it('posts messages to Expo and reads back one ticket each', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const sender = createExpoPushSender({
      accessToken: 'secret-token',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return new Response(
          JSON.stringify({
            data: [
              { status: 'ok', id: 'r1' },
              { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
            ],
          }),
          { status: 200 },
        );
      },
    });
    const tickets = await sender.send([
      { to: TOKEN, title: 'A', body: 'a' },
      { to: TOKEN, title: 'B', body: 'b' },
    ]);
    expect(tickets).toEqual([
      { status: 'ok', id: 'r1' },
      { status: 'error', message: 'gone', error: 'DeviceNotRegistered' },
    ]);
    expect(calls[0]!.url).toBe(EXPO_PUSH_URL);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer secret-token');
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body[0]).toMatchObject({ to: TOKEN, channelId: 'orders', sound: 'default' });
  });

  it('throws when Expo cannot be reached, so the job is retried', async () => {
    const sender = createExpoPushSender({
      fetch: async () => new Response('busy', { status: 503 }),
    });
    await expect(sender.send([{ to: TOKEN, title: 'A', body: 'a' }])).rejects.toThrow(/503/);
  });
});
