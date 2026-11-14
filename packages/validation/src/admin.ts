import { z } from 'zod';
import { allergenRefSchema } from './menu';
import { fulfilmentSchema, orderChannelSchema, orderStatusSchema } from './order';

// Contracts for the admin portal: orders and refunds, things to review, shop
// settings, customers, staff, reports and the audit log.

const id = z.string().uuid();
const pence = z.number().int();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-14');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 16:00');

// ---- orders --------------------------------------------------------------------

export const adminOrderQuerySchema = z.object({
  /** Order number, name, email, phone or postcode. */
  q: z.string().trim().max(80).optional(),
  /** Comma-separated statuses. */
  status: z.string().max(200).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type AdminOrderQuery = z.infer<typeof adminOrderQuerySchema>;

export const adminOrderRowSchema = z.object({
  id,
  orderNumber: z.number().int(),
  status: orderStatusSchema,
  channel: orderChannelSchema,
  fulfilment: fulfilmentSchema,
  createdAt: z.string(),
  scheduledFor: z.string().nullable(),
  paidAt: z.string().nullable(),
  customerName: z.string(),
  postcode: z.string().nullable(),
  totalPence: pence,
  refundedPence: pence,
});
export type AdminOrderRow = z.infer<typeof adminOrderRowSchema>;

export const adminOrderListSchema = z.object({
  orders: z.array(adminOrderRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminOrderList = z.infer<typeof adminOrderListSchema>;

const addressShape = z.object({
  line1: z.string(),
  line2: z.string(),
  town: z.string(),
  postcode: z.string(),
});

export const adminOrderDetailSchema = z.object({
  id,
  orderNumber: z.number().int(),
  status: orderStatusSchema,
  channel: orderChannelSchema,
  fulfilment: fulfilmentSchema,
  createdAt: z.string(),
  scheduledFor: z.string().nullable(),
  estimatedReadyAt: z.string(),
  paidAt: z.string().nullable(),
  customer: z.object({
    name: z.string(),
    email: z.string(),
    phone: z.string(),
    /** Null for guest orders. */
    userId: id.nullable(),
  }),
  address: addressShape.nullable(),
  notes: z.string(),
  rejectReason: z.string().nullable(),
  items: z.array(
    z.object({
      name: z.string(),
      variantName: z.string(),
      quantity: z.number().int(),
      lineTotalPence: pence,
      discountPence: pence,
      notes: z.string(),
      allergens: z.array(allergenRefSchema),
      allergensConfirmed: z.boolean(),
      options: z.array(z.object({ groupName: z.string(), name: z.string(), pricePence: pence })),
    }),
  ),
  subtotalPence: pence,
  discountPence: pence,
  deliveryFeePence: pence,
  tipPence: pence,
  vatPence: pence,
  totalPence: pence,
  promotions: z.array(
    z.object({ name: z.string(), code: z.string().nullable(), discountPence: pence }),
  ),
  payments: z.array(
    z.object({
      provider: z.enum(['stripe', 'simulator', 'cash']),
      ref: z.string(),
      amountPence: pence,
      refundedPence: pence,
      status: z.string(),
      disputed: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  refunds: z.array(
    z.object({
      id,
      amountPence: pence,
      reason: z.string(),
      status: z.enum(['requested', 'succeeded', 'failed']),
      error: z.string().nullable(),
      requestedBy: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  timeline: z.array(
    z.object({
      status: orderStatusSchema,
      at: z.string(),
      actor: z.string().nullable(),
      actorRole: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
  /** What can still be refunded: paid, minus refunded or asked for. */
  refundablePence: pence,
  /** Status moves a manager can make from here (not refunds or cancelling). */
  allowedMoves: z.array(orderStatusSchema),
  canCancel: z.boolean(),
});
export type AdminOrderDetail = z.infer<typeof adminOrderDetailSchema>;

export const refundRequestSchema = z.object({
  /** Null refunds everything that is left. */
  amountPence: z.number().int().min(1).max(1_000_000).nullable(),
  reason: z.string().trim().min(3, 'Give a short reason').max(300),
});
export type RefundRequest = z.infer<typeof refundRequestSchema>;

export const refundResultSchema = z.object({
  /** done: refunded; pending: the provider will confirm; needs_review: it failed and is queued. */
  refund: z.enum(['done', 'pending', 'needs_review', 'none']),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Give a short reason').max(300),
});

export const adminMoveSchema = z.object({ to: orderStatusSchema });

// ---- things to review ------------------------------------------------------------

export const reviewItemSchema = z.object({
  id: z.number().int(),
  kind: z.string(),
  status: z.enum(['pending', 'running', 'done', 'failed']),
  orderId: id.nullable(),
  orderNumber: z.number().int().nullable(),
  reason: z.string(),
  detail: z.string().nullable(),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const reviewListSchema = z.object({
  /** Payment problems waiting for a person. */
  payments: z.array(reviewItemSchema),
  /** Background work (emails) that gave up after its retries. */
  failedJobs: z.array(reviewItemSchema),
});
export type ReviewList = z.infer<typeof reviewListSchema>;

export const resolveReviewSchema = z.object({
  note: z.string().trim().min(3, 'Say what you did').max(300),
});

// ---- shop settings ---------------------------------------------------------------

export const shopSettingsSchema = z.object({
  shopName: z.string().trim().min(2).max(80),
  orderingPaused: z.boolean(),
  pausedMessage: z.string().trim().max(200),
  busyMode: z.boolean(),
  busyExtraMinutes: z.number().int().min(0).max(180),
  collectionMinutes: z.number().int().min(5).max(180),
  deliveryMinutes: z.number().int().min(5).max(240),
  slotMinutes: z.union([
    z.literal(5),
    z.literal(10),
    z.literal(15),
    z.literal(20),
    z.literal(30),
    z.literal(60),
  ]),
  maxScheduleDays: z.number().int().min(0).max(14),
  tipsEnabled: z.boolean(),
  pendingPaymentMinutes: z.number().int().min(5).max(240),
});
export type ShopSettings = z.infer<typeof shopSettingsSchema>;

export const openingDaySchema = z.object({
  weekday: z.number().int().min(0).max(6),
  opens: time,
  /** At or before `opens` means closing after midnight. */
  closes: time,
  isClosed: z.boolean(),
});

export const openingHoursSchema = z
  .array(openingDaySchema)
  .length(7)
  .refine((days) => new Set(days.map((d) => d.weekday)).size === 7, {
    message: 'Give each day of the week once',
  });
export type OpeningHours = z.infer<typeof openingHoursSchema>;

export const closureSchema = z.object({
  date: isoDate,
  reason: z.string().trim().max(120),
});
export type Closure = z.infer<typeof closureSchema>;

/** An outward postcode such as ME14 or ME1. */
const outwardCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{1,2}[0-9][0-9A-Z]?$/, 'Use the first half of a postcode, like ME14');

export const saveZoneSchema = z.object({
  name: z.string().trim().min(1).max(60),
  postcodePrefixes: z
    .array(outwardCode)
    .min(1, 'Add at least one postcode area')
    .max(50)
    .refine((list) => new Set(list).size === list.length, {
      message: 'Each postcode area can only be listed once',
    }),
  feePence: z.number().int().min(0).max(10_000),
  minOrderPence: z.number().int().min(0).max(100_000),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type SaveZoneInput = z.infer<typeof saveZoneSchema>;

export const zoneSchema = saveZoneSchema.extend({ id });
export type Zone = z.infer<typeof zoneSchema>;

export const shopConfigurationSchema = z.object({
  settings: shopSettingsSchema,
  hours: openingHoursSchema,
  closures: z.array(closureSchema),
  zones: z.array(zoneSchema),
  timezone: z.string(),
});
export type ShopConfiguration = z.infer<typeof shopConfigurationSchema>;

// ---- customers ------------------------------------------------------------------

export const customerQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const customerRowSchema = z.object({
  email: z.string(),
  userId: id.nullable(),
  name: z.string(),
  phone: z.string(),
  orders: z.number().int(),
  spentPence: pence,
  lastOrderAt: z.string().nullable(),
  blocked: z.boolean(),
  marketingOptIn: z.boolean(),
});
export type CustomerRow = z.infer<typeof customerRowSchema>;

export const customerListSchema = z.object({
  customers: z.array(customerRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type CustomerList = z.infer<typeof customerListSchema>;

export const customerDetailSchema = z.object({
  email: z.string(),
  userId: id.nullable(),
  name: z.string(),
  phone: z.string(),
  accountCreatedAt: z.string().nullable(),
  marketingOptIn: z.boolean(),
  marketingOptInAt: z.string().nullable(),
  blocked: z.boolean(),
  notes: z.string(),
  orders: z.array(adminOrderRowSchema),
  stats: z.object({ orders: z.number().int(), spentPence: pence, refundedPence: pence }),
});
export type CustomerDetail = z.infer<typeof customerDetailSchema>;

export const customerFlagsSchema = z.object({
  blocked: z.boolean(),
  notes: z.string().trim().max(1000),
});
export type CustomerFlagsInput = z.infer<typeof customerFlagsSchema>;

// ---- staff -------------------------------------------------------------------------

export const STAFF_ROLES = ['kitchen', 'manager', 'admin'] as const;

export const staffMemberSchema = z.object({
  userId: id,
  email: z.string(),
  role: z.enum(STAFF_ROLES),
  grantedAt: z.string(),
  lastSignInAt: z.string().nullable(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const setStaffRoleSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(200)),
  /** Null removes staff access. */
  role: z.enum(STAFF_ROLES).nullable(),
});
export type SetStaffRoleInput = z.infer<typeof setStaffRoleSchema>;

// ---- reports -------------------------------------------------------------------------

export const reportQuerySchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to, { path: ['to'], message: 'The end must be on or after the start' })
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 400 * 86_400_000, {
    path: ['to'],
    message: 'Choose a range of up to 400 days',
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const salesDaySchema = z.object({
  day: isoDate,
  orders: z.number().int(),
  refundedOrders: z.number().int(),
  grossPence: pence,
  foodPence: pence,
  discountPence: pence,
  deliveryPence: pence,
  tipPence: pence,
  vatPence: pence,
  refundedPence: pence,
  vatRefundedPence: pence,
});
export type SalesDay = z.infer<typeof salesDaySchema>;

export const salesReportSchema = z.object({
  from: isoDate,
  to: isoDate,
  days: z.array(salesDaySchema),
  totals: salesDaySchema.omit({ day: true }),
  topItems: z.array(
    z.object({ name: z.string(), quantity: z.number().int(), revenuePence: pence }),
  ),
  byKind: z.array(
    z.object({
      fulfilment: fulfilmentSchema,
      channel: orderChannelSchema,
      orders: z.number().int(),
      netPence: pence,
    }),
  ),
  byHour: z.array(z.object({ hour: z.number().int(), orders: z.number().int() })),
  promotions: z.array(z.object({ name: z.string(), uses: z.number().int(), discountPence: pence })),
});
export type SalesReport = z.infer<typeof salesReportSchema>;

// ---- dashboard ---------------------------------------------------------------------------

export const dashboardSchema = z.object({
  today: salesDaySchema.omit({ day: true }),
  liveOrders: z.number().int(),
  awaitingAcceptance: z.number().int(),
  toReview: z.number().int(),
  orderingPaused: z.boolean(),
  busyMode: z.boolean(),
  shopOpen: z.boolean(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

// ---- audit log ---------------------------------------------------------------------------

export const auditQuerySchema = z.object({
  entity: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
  /** Show entries older than this id (paging). */
  before: z.coerce.number().int().min(1).optional(),
});

export const auditEntrySchema = z.object({
  id: z.number().int(),
  at: z.string(),
  actor: z.string().nullable(),
  actorRole: z.string().nullable(),
  action: z.enum(['insert', 'update', 'delete']),
  entity: z.string(),
  entityId: z.string().nullable(),
  /** Fields that changed, with before and after values. */
  changes: z.array(z.object({ field: z.string(), before: z.unknown(), after: z.unknown() })),
  reason: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditPageSchema = z.object({
  entries: z.array(auditEntrySchema),
  /** Pass as `before` for the next page, or null at the end. */
  nextBefore: z.number().int().nullable(),
});
export type AuditPage = z.infer<typeof auditPageSchema>;
