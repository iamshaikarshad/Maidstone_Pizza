import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import { isScheduledNow } from '@mp/pricing';
import {
  adminPromotionSchema,
  promotionSchema,
  promotionStatusPatchSchema,
  savePromotionSchema,
} from '@mp/validation';
import { errorBody, type AppEnv } from '../auth';
import { StoreError } from '../menu-store';

const ErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } });
const fail = (description: string) => ({ description, content: json(ErrorSchema) });
const errors = {
  400: fail('Invalid request'),
  401: fail('Not signed in'),
  403: fail('Not allowed'),
  404: fail('Not found'),
  409: fail('Conflict'),
};
const idParam = z.object({ id: z.string().uuid() });
const IdSchema = z.object({ id: z.string() });
const OkSchema = z.object({ ok: z.literal(true) });
const staff = { tags: ['Admin: promotions'], security: [{ bearerAuth: [] }] };
const STATUS = { not_found: 404, conflict: 409, invalid: 400, forbidden: 403 } as const;

const publicRoute = createRoute({
  method: 'get',
  path: '/v1/promotions',
  tags: ['Public'],
  summary: 'Offers that apply automatically, for the Special Offers page and banners',
  responses: {
    200: {
      description: 'Offers',
      content: json(z.array(promotionSchema.extend({ liveNow: z.boolean() }))),
    },
  },
});

const listRoute = createRoute({
  method: 'get',
  path: '/v1/admin/promotions',
  ...staff,
  summary: 'Every promotion with its codes and results',
  responses: {
    200: { description: 'Promotions', content: json(z.array(adminPromotionSchema)) },
    ...errors,
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/v1/admin/promotions',
  ...staff,
  summary: 'Create a promotion',
  request: { body: { required: true, content: json(savePromotionSchema) } },
  responses: { 201: { description: 'Created', content: json(IdSchema) }, ...errors },
});

const updateRoute = createRoute({
  method: 'put',
  path: '/v1/admin/promotions/{id}',
  ...staff,
  summary: 'Replace a promotion and its codes',
  request: { params: idParam, body: { required: true, content: json(savePromotionSchema) } },
  responses: { 200: { description: 'Saved', content: json(IdSchema) }, ...errors },
});

const statusRoute = createRoute({
  method: 'patch',
  path: '/v1/admin/promotions/{id}/status',
  ...staff,
  summary: 'Switch a promotion on, pause it, or return it to draft',
  request: { params: idParam, body: { required: true, content: json(promotionStatusPatchSchema) } },
  responses: { 200: { description: 'Saved', content: json(OkSchema) }, ...errors },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/v1/admin/promotions/{id}',
  ...staff,
  summary: 'Delete a promotion (past orders keep a record of what they were given)',
  request: { params: idParam },
  responses: { 200: { description: 'Deleted', content: json(OkSchema) }, ...errors },
});

export function registerPromotionRoutes(app: OpenAPIHono<AppEnv>) {
  app.openapi(publicRoute, async (c) => {
    const { order } = c.get('deps');
    const [promotions, config] = await Promise.all([
      order.orders.getActivePromotions(),
      order.orders.getShopConfig(),
    ]);
    const now = order.now();
    const body = promotions
      // Code-only offers are never advertised.
      .filter((p) => p.autoApply)
      .filter(
        (p) => !p.rules.conditions.endsAt || Date.parse(p.rules.conditions.endsAt) > now.getTime(),
      )
      .map((p) => ({ ...p, liveNow: isScheduledNow(p, now, config.timezone) }));
    c.header('Cache-Control', 'public, max-age=0, s-maxage=60');
    return c.json(body, 200);
  });

  async function attempt<T>(work: () => Promise<T>) {
    try {
      return { ok: true as const, value: await work() };
    } catch (error) {
      if (error instanceof StoreError) return { ok: false as const, error };
      throw error;
    }
  }

  app.openapi(listRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('deps').promotions.list(c.get('token')!), 200);
  });

  app.openapi(createRouteDef, async (c) => {
    const result = await attempt(() =>
      c.get('deps').promotions.save(c.get('token')!, null, c.req.valid('json')),
    );
    if (!result.ok)
      return c.json(errorBody(result.error.code, result.error.message), STATUS[result.error.code]);
    return c.json({ id: result.value }, 201);
  });

  app.openapi(updateRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').promotions.save(c.get('token')!, c.req.valid('param').id, c.req.valid('json')),
    );
    if (!result.ok)
      return c.json(errorBody(result.error.code, result.error.message), STATUS[result.error.code]);
    return c.json({ id: result.value }, 200);
  });

  app.openapi(statusRoute, async (c) => {
    const result = await attempt(() =>
      c
        .get('deps')
        .promotions.setStatus(c.get('token')!, c.req.valid('param').id, c.req.valid('json').status),
    );
    if (!result.ok)
      return c.json(errorBody(result.error.code, result.error.message), STATUS[result.error.code]);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(deleteRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').promotions.remove(c.get('token')!, c.req.valid('param').id),
    );
    if (!result.ok)
      return c.json(errorBody(result.error.code, result.error.message), STATUS[result.error.code]);
    return c.json({ ok: true as const }, 200);
  });
}
