import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import {
  adminMoveSchema,
  adminOrderDetailSchema,
  adminOrderListSchema,
  adminOrderQuerySchema,
  auditPageSchema,
  auditQuerySchema,
  cancelOrderSchema,
  closureSchema,
  customerDetailSchema,
  customerFlagsSchema,
  customerListSchema,
  customerQuerySchema,
  dashboardSchema,
  openingHoursSchema,
  refundRequestSchema,
  refundResultSchema,
  reportQuerySchema,
  resolveReviewSchema,
  reviewListSchema,
  salesReportSchema,
  saveZoneSchema,
  setStaffRoleSchema,
  shopConfigurationSchema,
  shopSettingsSchema,
  staffMemberSchema,
} from '@mp/validation';
import {
  adminOrderDetail,
  cancelOrderAsManager,
  dashboard,
  listAdminOrders,
  moveOrderAsManager,
  refundAsManager,
  toSalesReport,
} from '../admin';
import { errorBody, type AppEnv } from '../auth';
import { StoreError } from '../menu-store';
import { OrderActionError, RefundError } from '../order-store';

// The admin portal's API. Everything under /v1/admin is behind
// requireRole('manager') in app.ts; staff management needs an admin.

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
const OkSchema = z.object({ ok: z.literal(true) });
const IdSchema = z.object({ id: z.string() });
const idParam = z.object({ id: z.string().uuid() });
const jobParam = z.object({ id: z.coerce.number().int().min(1) });
const ok = (description = 'Done') => ({ description, content: json(OkSchema) });
const secured = (tag: string) => ({ tags: [tag], security: [{ bearerAuth: [] }] });

type Failure = { code: string; message: string; status: 400 | 403 | 404 | 409 };

/** Turns the errors the stores and actions throw on purpose into responses. */
function known(error: unknown): Failure | null {
  if (error instanceof StoreError) {
    const status = { not_found: 404, conflict: 409, invalid: 400, forbidden: 403 } as const;
    return { code: error.code, message: error.message, status: status[error.code] };
  }
  if (error instanceof OrderActionError) {
    const status = { not_found: 404, invalid_transition: 409, invalid: 400 } as const;
    return { code: error.code, message: error.message, status: status[error.code] };
  }
  if (error instanceof RefundError) {
    return { code: error.code, message: error.message, status: 409 };
  }
  return null;
}

async function attempt<T>(
  work: () => Promise<T>,
): Promise<{ ok: true; value: T } | ({ ok: false } & Failure)> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    const failure = known(error);
    if (failure) return { ok: false, ...failure };
    throw error;
  }
}

// ---- route definitions ----------------------------------------------------------------

const dashboardRoute = createRoute({
  method: 'get',
  path: '/v1/admin/dashboard',
  ...secured('Admin: dashboard'),
  summary: "Today's figures and what needs attention",
  responses: { 200: { description: 'Dashboard', content: json(dashboardSchema) }, ...errors },
});

const ordersRoute = createRoute({
  method: 'get',
  path: '/v1/admin/orders',
  ...secured('Admin: orders'),
  summary: 'Find orders by number, customer, status or date',
  request: { query: adminOrderQuerySchema },
  responses: { 200: { description: 'Orders', content: json(adminOrderListSchema) }, ...errors },
});

const orderRoute = createRoute({
  method: 'get',
  path: '/v1/admin/orders/{id}',
  ...secured('Admin: orders'),
  summary: 'One order with payments, refunds and full history',
  request: { params: idParam },
  responses: { 200: { description: 'Order', content: json(adminOrderDetailSchema) }, ...errors },
});

const refundRoute = createRoute({
  method: 'post',
  path: '/v1/admin/orders/{id}/refund',
  ...secured('Admin: orders'),
  summary: 'Refund all or part of an order',
  request: { params: idParam, body: { required: true, content: json(refundRequestSchema) } },
  responses: { 200: { description: 'Refund', content: json(refundResultSchema) }, ...errors },
});

const cancelRoute = createRoute({
  method: 'post',
  path: '/v1/admin/orders/{id}/cancel',
  ...secured('Admin: orders'),
  summary: 'Cancel an order and refund what was paid',
  request: { params: idParam, body: { required: true, content: json(cancelOrderSchema) } },
  responses: { 200: { description: 'Cancelled', content: json(refundResultSchema) }, ...errors },
});

const moveRoute = createRoute({
  method: 'post',
  path: '/v1/admin/orders/{id}/status',
  ...secured('Admin: orders'),
  summary: 'Move an order on by hand (for example, mark it completed)',
  request: { params: idParam, body: { required: true, content: json(adminMoveSchema) } },
  responses: { 200: ok('Moved'), ...errors },
});

const reviewsRoute = createRoute({
  method: 'get',
  path: '/v1/admin/reviews',
  ...secured('Admin: orders'),
  summary: 'Payment problems and background work that need a person',
  responses: { 200: { description: 'To review', content: json(reviewListSchema) }, ...errors },
});

const resolveRoute = createRoute({
  method: 'post',
  path: '/v1/admin/reviews/{id}/resolve',
  ...secured('Admin: orders'),
  summary: 'Mark a payment problem as dealt with',
  request: { params: jobParam, body: { required: true, content: json(resolveReviewSchema) } },
  responses: { 200: ok('Resolved'), ...errors },
});

const retryRoute = createRoute({
  method: 'post',
  path: '/v1/admin/jobs/{id}/retry',
  ...secured('Admin: orders'),
  summary: 'Try a failed email again',
  request: { params: jobParam },
  responses: { 200: ok('Queued'), ...errors },
});

const settingsRoute = createRoute({
  method: 'get',
  path: '/v1/admin/settings',
  ...secured('Admin: settings'),
  summary: 'Shop settings, opening hours, closures and delivery areas',
  responses: {
    200: { description: 'Settings', content: json(shopConfigurationSchema) },
    ...errors,
  },
});

const saveSettingsRoute = createRoute({
  method: 'put',
  path: '/v1/admin/settings',
  ...secured('Admin: settings'),
  summary: 'Save shop settings (pause ordering, busy mode, times)',
  request: { body: { required: true, content: json(shopSettingsSchema) } },
  responses: { 200: ok('Saved'), ...errors },
});

const saveHoursRoute = createRoute({
  method: 'put',
  path: '/v1/admin/settings/hours',
  ...secured('Admin: settings'),
  summary: 'Save the weekly opening hours',
  request: { body: { required: true, content: json(openingHoursSchema) } },
  responses: { 200: ok('Saved'), ...errors },
});

const addClosureRoute = createRoute({
  method: 'post',
  path: '/v1/admin/settings/closures',
  ...secured('Admin: settings'),
  summary: 'Close the shop on a date',
  request: { body: { required: true, content: json(closureSchema) } },
  responses: { 200: ok('Saved'), ...errors },
});

const removeClosureRoute = createRoute({
  method: 'delete',
  path: '/v1/admin/settings/closures/{date}',
  ...secured('Admin: settings'),
  summary: 'Reopen on a date that was closed',
  request: { params: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }) },
  responses: { 200: ok('Removed'), ...errors },
});

const createZoneRoute = createRoute({
  method: 'post',
  path: '/v1/admin/settings/zones',
  ...secured('Admin: settings'),
  summary: 'Add a delivery area',
  request: { body: { required: true, content: json(saveZoneSchema) } },
  responses: { 201: { description: 'Created', content: json(IdSchema) }, ...errors },
});

const updateZoneRoute = createRoute({
  method: 'put',
  path: '/v1/admin/settings/zones/{id}',
  ...secured('Admin: settings'),
  summary: 'Change a delivery area',
  request: { params: idParam, body: { required: true, content: json(saveZoneSchema) } },
  responses: { 200: { description: 'Saved', content: json(IdSchema) }, ...errors },
});

const deleteZoneRoute = createRoute({
  method: 'delete',
  path: '/v1/admin/settings/zones/{id}',
  ...secured('Admin: settings'),
  summary: 'Remove a delivery area (past orders keep their details)',
  request: { params: idParam },
  responses: { 200: ok('Removed'), ...errors },
});

const customersRoute = createRoute({
  method: 'get',
  path: '/v1/admin/customers',
  ...secured('Admin: customers'),
  summary: 'Customers, accounts and guests, by email',
  request: { query: customerQuerySchema },
  responses: { 200: { description: 'Customers', content: json(customerListSchema) }, ...errors },
});

const customerRoute = createRoute({
  method: 'get',
  path: '/v1/admin/customers/detail',
  ...secured('Admin: customers'),
  summary: 'One customer with their orders',
  request: { query: z.object({ email: z.email().max(200) }) },
  responses: { 200: { description: 'Customer', content: json(customerDetailSchema) }, ...errors },
});

const flagsRoute = createRoute({
  method: 'put',
  path: '/v1/admin/customers/{id}/flags',
  ...secured('Admin: customers'),
  summary: 'Block or unblock an account, and keep staff notes',
  request: { params: idParam, body: { required: true, content: json(customerFlagsSchema) } },
  responses: { 200: ok('Saved'), ...errors },
});

const staffRoute = createRoute({
  method: 'get',
  path: '/v1/admin/staff',
  ...secured('Admin: staff'),
  summary: 'Everyone with staff access (admins only)',
  responses: {
    200: { description: 'Staff', content: json(z.array(staffMemberSchema)) },
    ...errors,
  },
});

const setStaffRoute = createRoute({
  method: 'put',
  path: '/v1/admin/staff',
  ...secured('Admin: staff'),
  summary: "Give, change or remove someone's staff access (admins only)",
  request: { body: { required: true, content: json(setStaffRoleSchema) } },
  responses: { 200: ok('Saved'), ...errors },
});

const salesRoute = createRoute({
  method: 'get',
  path: '/v1/admin/reports/sales',
  ...secured('Admin: reports'),
  summary: 'Sales, VAT, refunds, best sellers and offers between two dates',
  request: { query: reportQuerySchema },
  responses: { 200: { description: 'Report', content: json(salesReportSchema) }, ...errors },
});

const auditRoute = createRoute({
  method: 'get',
  path: '/v1/admin/audit',
  ...secured('Admin: audit log'),
  summary: 'Who changed what, newest first',
  request: { query: auditQuerySchema },
  responses: { 200: { description: 'Audit log', content: json(auditPageSchema) }, ...errors },
});

// ---- handlers -------------------------------------------------------------------------------

export function registerAdminRoutes(app: OpenAPIHono<AppEnv>) {
  app.openapi(dashboardRoute, async (c) => {
    const deps = c.get('deps');
    c.header('Cache-Control', 'no-store');
    return c.json(await dashboard(deps.order, deps.adminStore), 200);
  });

  app.openapi(ordersRoute, async (c) => {
    const deps = c.get('deps');
    c.header('Cache-Control', 'no-store');
    return c.json(await listAdminOrders(deps.order, deps.adminStore, c.req.valid('query')), 200);
  });

  app.openapi(orderRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    const order = await adminOrderDetail(c.get('deps').adminStore, c.req.valid('param').id);
    if (!order) return c.json(errorBody('not_found', 'Order not found.'), 404);
    return c.json(order, 200);
  });

  app.openapi(refundRoute, async (c) => {
    const { amountPence, reason } = c.req.valid('json');
    const result = await attempt(() =>
      refundAsManager(
        c.get('deps').order,
        c.req.valid('param').id,
        amountPence,
        reason,
        c.get('user')!,
      ),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json(result.value, 200);
  });

  app.openapi(cancelRoute, async (c) => {
    const result = await attempt(() =>
      cancelOrderAsManager(
        c.get('deps').order,
        c.req.valid('param').id,
        c.req.valid('json').reason,
        c.get('user')!,
      ),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json(result.value, 200);
  });

  app.openapi(moveRoute, async (c) => {
    const result = await attempt(() =>
      moveOrderAsManager(
        c.get('deps').order,
        c.req.valid('param').id,
        c.req.valid('json').to,
        c.get('user')!,
      ),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(reviewsRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('deps').adminStore.listReviews(), 200);
  });

  app.openapi(resolveRoute, async (c) => {
    const user = c.get('user')!;
    const found = await c
      .get('deps')
      .adminStore.resolveReview(c.req.valid('param').id, c.req.valid('json').note, {
        id: user.id,
        email: user.email,
      });
    if (!found) return c.json(errorBody('not_found', 'That problem is already dealt with.'), 404);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(retryRoute, async (c) => {
    const found = await c.get('deps').adminStore.retryJob(c.req.valid('param').id);
    if (!found)
      return c.json(errorBody('not_found', 'That job is not waiting to be retried.'), 404);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(settingsRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('deps').adminStore.getSettings(), 200);
  });

  app.openapi(saveSettingsRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.saveSettings(c.get('token')!, c.req.valid('json')),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(saveHoursRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.saveHours(c.get('token')!, c.req.valid('json')),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(addClosureRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.addClosure(c.get('token')!, c.req.valid('json')),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(removeClosureRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.removeClosure(c.get('token')!, c.req.valid('param').date),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(createZoneRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.saveZone(c.get('token')!, null, c.req.valid('json')),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ id: result.value }, 201);
  });

  app.openapi(updateZoneRoute, async (c) => {
    const result = await attempt(() =>
      c
        .get('deps')
        .adminStore.saveZone(c.get('token')!, c.req.valid('param').id, c.req.valid('json')),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ id: result.value }, 200);
  });

  app.openapi(deleteZoneRoute, async (c) => {
    const result = await attempt(() =>
      c.get('deps').adminStore.deleteZone(c.get('token')!, c.req.valid('param').id),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(customersRoute, async (c) => {
    const { q, page } = c.req.valid('query');
    c.header('Cache-Control', 'no-store');
    const { customers, total } = await c.get('deps').adminStore.listCustomers(q, page);
    return c.json({ customers, total, page, pageSize: 50 }, 200);
  });

  app.openapi(customerRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    const customer = await c.get('deps').adminStore.getCustomer(c.req.valid('query').email);
    if (!customer) return c.json(errorBody('not_found', 'Customer not found.'), 404);
    return c.json(customer, 200);
  });

  app.openapi(flagsRoute, async (c) => {
    const user = c.get('user')!;
    const result = await attempt(() =>
      c
        .get('deps')
        .adminStore.setCustomerFlags(
          c.get('token')!,
          c.req.valid('param').id,
          c.req.valid('json'),
          user.id,
        ),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(staffRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('deps').adminStore.listStaff(), 200);
  });

  app.openapi(setStaffRoute, async (c) => {
    const { email, role } = c.req.valid('json');
    const result = await attempt(() =>
      c.get('deps').adminStore.setStaffRole(email, role, c.get('user')!.id),
    );
    if (!result.ok) return c.json(errorBody(result.code, result.message), result.status);
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(salesRoute, async (c) => {
    const { from, to } = c.req.valid('query');
    c.header('Cache-Control', 'no-store');
    return c.json(toSalesReport(await c.get('deps').adminStore.salesReport(from, to)), 200);
  });

  app.openapi(auditRoute, async (c) => {
    const { entity, before } = c.req.valid('query');
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('deps').adminStore.auditPage(entity, before), 200);
  });
}
