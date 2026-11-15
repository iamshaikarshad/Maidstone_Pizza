import type { SupabaseClient } from '@supabase/supabase-js';
import type { DayHours, ZoneRule } from '@mp/pricing';
import {
  promotionRulesSchema,
  type KitchenOrder,
  type OrderSummary,
  type OrderView,
  type Promotion,
} from '@mp/validation';
import type { PaymentEvent } from './payments';

// Everything the order flow needs from the database. Faked in tests.
//
// The Supabase implementation uses the secret-key client: customers have no
// write access to these tables at all, so every write goes through the SQL
// functions in the orders migration, which enforce the state machine, the
// totals and exactly-once payment handling.

export interface ShopConfig {
  name: string;
  timezone: string;
  orderingPaused: boolean;
  pausedMessage: string;
  busyMode: boolean;
  busyExtraMinutes: number;
  collectionMinutes: number;
  deliveryMinutes: number;
  slotMinutes: number;
  maxScheduleDays: number;
  cashEnabled: boolean;
  tipsEnabled: boolean;
  hours: DayHours[];
  closures: string[];
  zones: ZoneRule[];
}

export interface NewOrder {
  userId: string | null;
  channel: 'web' | 'app';
  fulfilment: 'delivery' | 'collection';
  scheduledFor: string | null;
  estimatedReadyAt: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: { line1: string; line2: string; town: string; postcode: string } | null;
  deliveryZoneId: string | null;
  notes: string;
  subtotalPence: number;
  discountPence: number;
  deliveryFeePence: number;
  tipPence: number;
  vatPence: number;
  totalPence: number;
  allergenAcknowledged: boolean;
  idempotencyKey: string;
  /** Offers used, with what each took off. Usage limits are re-checked when stored. */
  promotions: Array<{
    promotionId: string;
    code: string | null;
    discountPence: number;
    deliveryWaivedPence: number;
  }>;
  items: Array<{
    itemId: string;
    name: string;
    variantName: string;
    quantity: number;
    unitPricePence: number;
    optionsPence: number;
    lineTotalPence: number;
    /** Taken off this line by offers. */
    discountPence: number;
    vatRateBp: number;
    notes: string;
    allergens: Array<{ code: string; mayContain: boolean }>;
    allergensConfirmed: boolean;
    options: Array<{ optionId: string; groupName: string; name: string; pricePence: number }>;
  }>;
}

/** An order plus the fields used to decide who may see it. */
export interface OrderRecord {
  view: OrderView;
  userId: string | null;
  customerEmail: string;
}

export interface PaymentRecord {
  provider: 'stripe' | 'simulator' | 'cash';
  ref: string;
  amountPence: number;
  status: string;
}

export interface Job {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
}

export interface PromoCodeRecord {
  code: string;
  promotionId: string;
  maxRedemptions: number | null;
}

/** A refund reserved against an order's payment, ready to send to the provider. */
export interface RefundTicket {
  refundId: string;
  provider: 'stripe' | 'simulator' | 'cash';
  ref: string;
  amountPence: number;
  /** Everything refunded on the payment once this one goes through. */
  refundedAfterPence: number;
}

/** A refund that cannot be made. */
export class RefundError extends Error {
  readonly code: 'no_payment' | 'too_much';

  constructor(code: RefundError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** An offer ran out between pricing and saving the order. */
export class PromotionUnavailableError extends Error {
  constructor() {
    super('An offer in your basket is no longer available.');
  }
}

/** Turns stored promotion rows into engine promotions, skipping any that no longer validate. */
export function toPromotions(rows: PromotionRow[], log: (line: string) => void = console.warn) {
  const out: Promotion[] = [];
  for (const row of rows) {
    const rules = promotionRulesSchema.safeParse(row.rules);
    if (!rules.success) {
      log(
        JSON.stringify({ level: 'warn', message: 'promotion skipped: invalid rules', id: row.id }),
      );
      continue;
    }
    out.push({
      id: row.id,
      name: row.name,
      description: row.description,
      priority: row.priority,
      stackingGroup: row.stacking_group,
      exclusive: row.exclusive,
      autoApply: row.auto_apply,
      rules: rules.data,
      banner: { show: row.banner_show, headline: row.banner_headline, body: row.banner_body },
    });
  }
  return out;
}

export interface PromotionRow {
  id: string;
  name: string;
  description: string;
  status: 'draft' | 'active' | 'paused';
  priority: number;
  stacking_group: string;
  exclusive: boolean;
  auto_apply: boolean;
  rules: unknown;
  banner_show: boolean;
  banner_headline: string;
  banner_body: string;
  updated_at: string;
}

export const PROMOTION_COLUMNS =
  'id, name, description, status, priority, stacking_group, exclusive, auto_apply, rules, ' +
  'banner_show, banner_headline, banner_body, updated_at';

/** Who is making a change, for the order history. */
export interface Actor {
  id: string | null;
  role: string;
}

/** A kitchen action that could not be applied. */
export class OrderActionError extends Error {
  readonly code: 'not_found' | 'invalid_transition' | 'invalid';

  constructor(code: OrderActionError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export const ACTIVE_KITCHEN_STATUSES = [
  'RECEIVED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
] as const;

export type PaymentOutcome =
  | 'duplicate'
  | 'unknown_payment'
  | 'paid'
  | 'amount_mismatch'
  | 'needs_review'
  | 'failed'
  | 'refunded'
  | 'partially_refunded'
  | 'disputed'
  | 'ignored';

export interface OrderStore {
  getShopConfig(): Promise<ShopConfig>;
  /** `created` is false when the idempotency key was already used. */
  createOrder(order: NewOrder): Promise<{ id: string; orderNumber: number; created: boolean }>;
  attachPayment(
    orderId: string,
    payment: { provider: 'stripe' | 'simulator'; ref: string; amountPence: number },
  ): Promise<void>;
  getPayment(orderId: string): Promise<PaymentRecord | null>;
  getOrder(id: string): Promise<OrderRecord | null>;
  listOrdersForUser(userId: string): Promise<OrderSummary[]>;
  /** Cancels an order that never reached payment. No-op if it is no longer unpaid. */
  cancelUnpaid(orderId: string, reason: string): Promise<void>;
  /** Applies a verified payment event exactly once. */
  recordPaymentEvent(event: PaymentEvent): Promise<PaymentOutcome>;
  /** Cancels unpaid orders past the time limit; returns payments to cancel with the provider. */
  expirePending(): Promise<Array<{ orderId: string; providerRef: string | null }>>;
  claimJobs(limit: number, kinds: string[]): Promise<Job[]>;

  // ---- promotions ----
  /** Promotions switched on by staff. Rules that no longer validate are skipped. */
  getActivePromotions(): Promise<Promotion[]>;
  findPromoCode(code: string): Promise<PromoCodeRecord | null>;
  /** Uses so far that count against limits: in total and by this customer. */
  promotionUsage(
    promotionIds: string[],
    customer: { userId: string | null; email: string | null },
  ): Promise<Map<string, { total: number; mine: number }>>;
  promoCodeUsage(code: string): Promise<number>;
  hasPreviousOrder(customer: { userId: string | null; email: string | null }): Promise<boolean>;
  enqueueJob(kind: string, payload: Record<string, unknown>): Promise<void>;

  // ---- kitchen ----
  /** Every order the kitchen is working on, plus those finished since `finishedSince`. */
  listKitchenOrders(finishedSince: Date): Promise<KitchenOrder[]>;
  acceptOrder(orderId: string, prepMinutes: number, actor: Actor): Promise<void>;
  rejectOrder(orderId: string, reason: string, actor: Actor): Promise<void>;
  transitionOrder(
    orderId: string,
    to: OrderView['status'],
    actor: Actor,
    reason: string,
  ): Promise<void>;
  /** False when the item is not on that order. */
  setItemDone(orderId: string, itemId: string, done: boolean): Promise<boolean>;
  finishJob(id: number, ok: boolean, error: string | null): Promise<void>;

  // ---- refunds and customers ----
  /**
   * Reserves a refund on the order's payment. `amountPence` null means all that
   * is left. Null when nothing is left. Throws RefundError.
   */
  requestRefund(
    orderId: string,
    amountPence: number | null,
    reason: string,
    actor: Actor,
  ): Promise<RefundTicket | null>;
  /** Records the provider's answer. A refused refund frees its amount again. */
  finishRefund(refundId: string, ok: boolean, error: string | null): Promise<void>;
  /** True when staff have stopped this account ordering online. */
  isCustomerBlocked(userId: string): Promise<boolean>;

  // ---- app notifications ----
  setPushToken(orderId: string, token: string): Promise<void>;
  /** The order a payment belongs to, from the provider's reference. */
  orderIdForPayment(providerRef: string): Promise<string | null>;
  getPushToken(orderId: string): Promise<string | null>;
  clearPushToken(orderId: string): Promise<void>;
}

interface SettingsRow {
  shop_name: string;
  timezone: string;
  ordering_paused: boolean;
  paused_message: string;
  busy_mode: boolean;
  busy_extra_minutes: number;
  collection_minutes: number;
  delivery_minutes: number;
  slot_minutes: number;
  max_schedule_days: number;
  cash_enabled: boolean;
  tips_enabled: boolean;
}

const ORDER_COLUMNS =
  'id, order_number, user_id, status, fulfilment, created_at, scheduled_for, estimated_ready_at, paid_at, ' +
  'customer_name, customer_email, address, notes, subtotal_pence, discount_pence, delivery_fee_pence, ' +
  'tip_pence, vat_pence, total_pence, ' +
  'order_items(name, variant_name, quantity, line_total_pence, notes, sort_order, ' +
  'order_item_options(name, price_pence, sort_order)), ' +
  'order_status_events(id, to_status, created_at), ' +
  'promotion_redemptions(promotion_name, discount_pence, id)';

interface OrderRow {
  id: string;
  order_number: number;
  user_id: string | null;
  status: OrderView['status'];
  fulfilment: OrderView['fulfilment'];
  created_at: string;
  scheduled_for: string | null;
  estimated_ready_at: string;
  paid_at: string | null;
  customer_name: string;
  customer_email: string;
  address: { line1?: string; line2?: string; town?: string; postcode?: string } | null;
  notes: string;
  subtotal_pence: number;
  discount_pence: number;
  delivery_fee_pence: number;
  tip_pence: number;
  vat_pence: number;
  total_pence: number;
  order_items: Array<{
    name: string;
    variant_name: string;
    quantity: number;
    line_total_pence: number;
    notes: string;
    sort_order: number;
    order_item_options: Array<{ name: string; price_pence: number; sort_order: number }>;
  }>;
  order_status_events: Array<{ id: number; to_status: OrderView['status']; created_at: string }>;
  promotion_redemptions?: Array<{ promotion_name: string; discount_pence: number; id: number }>;
}

export function toOrderRecord(row: OrderRow): OrderRecord {
  return {
    userId: row.user_id,
    customerEmail: row.customer_email,
    view: {
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      fulfilment: row.fulfilment,
      createdAt: row.created_at,
      scheduledFor: row.scheduled_for,
      estimatedReadyAt: row.estimated_ready_at,
      paidAt: row.paid_at,
      customerName: row.customer_name,
      address: row.address
        ? {
            line1: row.address.line1 ?? '',
            line2: row.address.line2 ?? '',
            town: row.address.town ?? '',
            postcode: row.address.postcode ?? '',
          }
        : null,
      notes: row.notes,
      items: [...row.order_items]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((item) => ({
          name: item.name,
          variantName: item.variant_name,
          quantity: item.quantity,
          lineTotalPence: item.line_total_pence,
          notes: item.notes,
          options: [...item.order_item_options]
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((o) => ({ name: o.name, pricePence: o.price_pence })),
        })),
      subtotalPence: row.subtotal_pence,
      discountPence: row.discount_pence,
      deliveryFeePence: row.delivery_fee_pence,
      tipPence: row.tip_pence,
      vatPence: row.vat_pence,
      totalPence: row.total_pence,
      promotions: [...(row.promotion_redemptions ?? [])]
        .sort((a, b) => a.id - b.id)
        .map((r) => ({ name: r.promotion_name, discountPence: r.discount_pence })),
      timeline: [...row.order_status_events]
        .sort((a, b) => a.id - b.id)
        .map((e) => ({ status: e.to_status, at: e.created_at })),
    },
  };
}

const KITCHEN_COLUMNS =
  'id, order_number, status, channel, fulfilment, created_at, paid_at, scheduled_for, estimated_ready_at, ' +
  'updated_at, customer_name, customer_phone, address, notes, reject_reason, ' +
  'order_items(id, name, variant_name, quantity, notes, done_at, allergens, allergens_confirmed, sort_order, ' +
  'order_item_options(group_name, name, sort_order))';

interface KitchenRow {
  id: string;
  order_number: number;
  status: KitchenOrder['status'];
  channel: KitchenOrder['channel'];
  fulfilment: KitchenOrder['fulfilment'];
  created_at: string;
  paid_at: string | null;
  scheduled_for: string | null;
  estimated_ready_at: string;
  updated_at: string;
  customer_name: string;
  customer_phone: string;
  address: { line1?: string; line2?: string; town?: string; postcode?: string } | null;
  notes: string;
  reject_reason: string | null;
  order_items: Array<{
    id: string;
    name: string;
    variant_name: string;
    quantity: number;
    notes: string;
    done_at: string | null;
    allergens: Array<{ code: string; mayContain: boolean }> | null;
    allergens_confirmed: boolean;
    sort_order: number;
    order_item_options: Array<{ group_name: string; name: string; sort_order: number }>;
  }>;
}

export function toKitchenOrder(row: KitchenRow): KitchenOrder {
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    channel: row.channel,
    fulfilment: row.fulfilment,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    scheduledFor: row.scheduled_for,
    estimatedReadyAt: row.estimated_ready_at,
    updatedAt: row.updated_at,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    address: row.address
      ? {
          line1: row.address.line1 ?? '',
          line2: row.address.line2 ?? '',
          town: row.address.town ?? '',
          postcode: row.address.postcode ?? '',
        }
      : null,
    notes: row.notes,
    rejectReason: row.reject_reason,
    items: [...row.order_items]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((item) => ({
        id: item.id,
        name: item.name,
        variantName: item.variant_name,
        quantity: item.quantity,
        notes: item.notes,
        done: item.done_at !== null,
        allergens: item.allergens ?? [],
        allergensConfirmed: item.allergens_confirmed,
        options: [...item.order_item_options]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((o) => ({ groupName: o.group_name, name: o.name })),
      })),
  };
}

/** Maps the database's refusals of a kitchen action to something the API can report. */
function actionError(error: { message: string; code?: string }): Error {
  switch (error.code) {
    case '23514':
      return new OrderActionError(
        'invalid_transition',
        'That order has already moved on. The screen will refresh.',
      );
    case 'P0002':
      return new OrderActionError('not_found', 'Order not found.');
    case '22023':
      return new OrderActionError('invalid', 'Those details are not valid.');
    default:
      return new Error(`database error ${error.code ?? ''}: ${error.message}`);
  }
}

function check<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
  if (result.error) {
    throw new Error(`database error ${result.error.code ?? ''}: ${result.error.message}`);
  }
  return result.data;
}

/** `admin` must be the secret-key client. It never leaves this service. */
export function createOrderStore(admin: SupabaseClient): OrderStore {
  return {
    async getShopConfig() {
      const [settings, hours, closures, zones] = await Promise.all([
        admin.from('shop_settings').select('*').single(),
        admin.from('opening_hours').select('weekday, opens, closes, is_closed'),
        admin.from('holiday_closures').select('closed_on'),
        admin
          .from('delivery_zones')
          .select('id, name, postcode_prefixes, fee_pence, min_order_pence, is_active, sort_order'),
      ]);
      const s = check(settings) as SettingsRow;
      return {
        name: s.shop_name,
        timezone: s.timezone,
        orderingPaused: s.ordering_paused,
        pausedMessage: s.paused_message,
        busyMode: s.busy_mode,
        busyExtraMinutes: s.busy_extra_minutes,
        collectionMinutes: s.collection_minutes,
        deliveryMinutes: s.delivery_minutes,
        slotMinutes: s.slot_minutes,
        maxScheduleDays: s.max_schedule_days,
        cashEnabled: s.cash_enabled,
        tipsEnabled: s.tips_enabled,
        hours: (check(hours) ?? []).map((h) => ({
          weekday: h.weekday as number,
          opens: String(h.opens).slice(0, 5),
          closes: String(h.closes).slice(0, 5),
          isClosed: h.is_closed as boolean,
        })),
        closures: (check(closures) ?? []).map((c) => String(c.closed_on)),
        zones: (check(zones) ?? []).map((z) => ({
          id: z.id as string,
          name: z.name as string,
          postcodePrefixes: z.postcode_prefixes as string[],
          feePence: z.fee_pence as number,
          minOrderPence: z.min_order_pence as number,
          isActive: z.is_active as boolean,
          sortOrder: z.sort_order as number,
        })),
      };
    },

    async createOrder(order) {
      const response = await admin.rpc('create_order', {
        p: {
          user_id: order.userId,
          channel: order.channel,
          fulfilment: order.fulfilment,
          scheduled_for: order.scheduledFor,
          estimated_ready_at: order.estimatedReadyAt,
          customer_name: order.customerName,
          customer_email: order.customerEmail,
          customer_phone: order.customerPhone,
          address: order.address,
          delivery_zone_id: order.deliveryZoneId,
          notes: order.notes,
          subtotal_pence: order.subtotalPence,
          discount_pence: order.discountPence,
          delivery_fee_pence: order.deliveryFeePence,
          tip_pence: order.tipPence,
          vat_pence: order.vatPence,
          total_pence: order.totalPence,
          payment_method: 'card',
          allergen_acknowledged: order.allergenAcknowledged,
          idempotency_key: order.idempotencyKey,
          promotions: order.promotions.map((p) => ({
            promotion_id: p.promotionId,
            code: p.code,
            discount_pence: p.discountPence,
            delivery_waived_pence: p.deliveryWaivedPence,
          })),
          items: order.items.map((item) => ({
            item_id: item.itemId,
            name: item.name,
            variant_name: item.variantName,
            quantity: item.quantity,
            unit_price_pence: item.unitPricePence,
            options_pence: item.optionsPence,
            line_total_pence: item.lineTotalPence,
            discount_pence: item.discountPence,
            vat_rate_bp: item.vatRateBp,
            notes: item.notes,
            allergens: item.allergens,
            allergens_confirmed: item.allergensConfirmed,
            options: item.options.map((o) => ({
              option_id: o.optionId,
              group_name: o.groupName,
              name: o.name,
              price_pence: o.pricePence,
            })),
          })),
        },
      });
      // MP001: an offer reached a usage limit between pricing and saving.
      if (response.error?.code === 'MP001') throw new PromotionUnavailableError();
      const result = check(response) as { id: string; order_number: number; created: boolean };
      return { id: result.id, orderNumber: result.order_number, created: result.created };
    },

    async attachPayment(orderId, payment) {
      // A retried checkout reaches here twice with the same reference.
      check(
        await admin.from('payments').upsert(
          {
            order_id: orderId,
            provider: payment.provider,
            provider_ref: payment.ref,
            amount_pence: payment.amountPence,
          },
          { onConflict: 'provider_ref', ignoreDuplicates: true },
        ),
      );
    },

    async getPayment(orderId) {
      const rows = check(
        await admin
          .from('payments')
          .select('provider, provider_ref, amount_pence, status')
          .eq('order_id', orderId)
          .order('created_at', { ascending: false })
          .limit(1),
      );
      const row = rows?.[0];
      return row
        ? {
            provider: row.provider as PaymentRecord['provider'],
            ref: row.provider_ref as string,
            amountPence: row.amount_pence as number,
            status: row.status as string,
          }
        : null;
    },

    async getOrder(id) {
      const row = check(
        await admin.from('orders').select(ORDER_COLUMNS).eq('id', id).maybeSingle(),
      );
      return row ? toOrderRecord(row as unknown as OrderRow) : null;
    },

    async listOrdersForUser(userId) {
      const rows = check(
        await admin
          .from('orders')
          .select(
            'id, order_number, status, fulfilment, created_at, total_pence, order_items(quantity)',
          )
          .eq('user_id', userId)
          .neq('status', 'PENDING_PAYMENT')
          .order('created_at', { ascending: false })
          .limit(50),
      );
      return (rows ?? []).map((row) => ({
        id: row.id as string,
        orderNumber: row.order_number as number,
        status: row.status as OrderSummary['status'],
        fulfilment: row.fulfilment as OrderSummary['fulfilment'],
        createdAt: row.created_at as string,
        totalPence: row.total_pence as number,
        itemCount: ((row.order_items as Array<{ quantity: number }>) ?? []).reduce(
          (sum, i) => sum + i.quantity,
          0,
        ),
      }));
    },

    async cancelUnpaid(orderId, reason) {
      const { error } = await admin.rpc('transition_order', {
        p_order_id: orderId,
        p_to: 'CANCELLED',
        p_actor_id: null,
        p_actor_role: 'system',
        p_reason: reason,
      });
      // 23514: the guard refused because the order is no longer unpaid. Fine.
      if (error && error.code !== '23514') {
        throw new Error(`database error ${error.code ?? ''}: ${error.message}`);
      }
    },

    async recordPaymentEvent(event) {
      return check(
        await admin.rpc('record_payment_event', {
          p: {
            event_id: event.eventId,
            type: event.type,
            provider_ref: event.providerRef,
            amount_pence: event.amountPence ?? null,
            refunded_pence: event.refundedPence ?? null,
          },
        }),
      ) as PaymentOutcome;
    },

    async expirePending() {
      const rows = check(await admin.rpc('expire_pending_orders')) as Array<{
        order_id: string;
        provider_ref: string | null;
      }>;
      return (rows ?? []).map((r) => ({ orderId: r.order_id, providerRef: r.provider_ref }));
    },

    async claimJobs(limit, kinds) {
      const rows = check(
        await admin.rpc('claim_jobs', { p_limit: limit, p_kinds: kinds }),
      ) as Array<{
        id: number;
        kind: string;
        payload: Record<string, unknown>;
      }>;
      return (rows ?? []).map((r) => ({ id: r.id, kind: r.kind, payload: r.payload }));
    },

    async getActivePromotions() {
      const rows = check(
        await admin.from('promotions').select(PROMOTION_COLUMNS).eq('status', 'active'),
      );
      return toPromotions((rows ?? []) as unknown as PromotionRow[]);
    },

    async findPromoCode(code) {
      const row = check(
        await admin
          .from('promo_codes')
          .select('code, promotion_id, max_redemptions')
          .eq('code', code.trim().toUpperCase())
          .maybeSingle(),
      );
      return row
        ? {
            code: row.code as string,
            promotionId: row.promotion_id as string,
            maxRedemptions: row.max_redemptions as number | null,
          }
        : null;
    },

    async promotionUsage(promotionIds, customer) {
      const usage = new Map<string, { total: number; mine: number }>();
      if (promotionIds.length === 0) return usage;
      const rows = check(
        await admin.rpc('promotion_usage', {
          p_promotion_ids: promotionIds,
          p_user_id: customer.userId,
          p_email: customer.email,
        }),
      ) as Array<{ promotion_id: string; total: number; mine: number }>;
      for (const row of rows ?? []) {
        usage.set(row.promotion_id, { total: Number(row.total), mine: Number(row.mine) });
      }
      return usage;
    },

    async promoCodeUsage(code) {
      return Number(check(await admin.rpc('promo_code_usage', { p_code: code })));
    },

    async hasPreviousOrder(customer) {
      return Boolean(
        check(
          await admin.rpc('has_previous_order', {
            p_user_id: customer.userId,
            p_email: customer.email,
          }),
        ),
      );
    },

    async enqueueJob(kind, payload) {
      check(await admin.from('jobs').insert({ kind, payload }));
    },

    async listKitchenOrders(finishedSince) {
      const active = `status.in.(${ACTIVE_KITCHEN_STATUSES.join(',')})`;
      const recent = `and(status.in.(COLLECTED,COMPLETED,REJECTED,CANCELLED,REFUNDED),updated_at.gte.${finishedSince.toISOString()},paid_at.not.is.null)`;
      const rows = check(
        await admin
          .from('orders')
          .select(KITCHEN_COLUMNS)
          .or(`${active},${recent}`)
          .order('estimated_ready_at', { ascending: true })
          .limit(300),
      );
      return ((rows ?? []) as unknown as KitchenRow[]).map(toKitchenOrder);
    },

    async acceptOrder(orderId, prepMinutes, actor) {
      const { error } = await admin.rpc('kitchen_accept_order', {
        p_order_id: orderId,
        p_prep_minutes: prepMinutes,
        p_actor_id: actor.id,
        p_actor_role: actor.role,
      });
      if (error) throw actionError(error);
    },

    async rejectOrder(orderId, reason, actor) {
      const { error } = await admin.rpc('kitchen_reject_order', {
        p_order_id: orderId,
        p_reason: reason,
        p_actor_id: actor.id,
        p_actor_role: actor.role,
      });
      if (error) throw actionError(error);
    },

    async transitionOrder(orderId, to, actor, reason) {
      const { error } = await admin.rpc('transition_order', {
        p_order_id: orderId,
        p_to: to,
        p_actor_id: actor.id,
        p_actor_role: actor.role,
        p_reason: reason,
      });
      if (error) throw actionError(error);
    },

    async setItemDone(orderId, itemId, done) {
      return check(
        await admin.rpc('kitchen_set_item_done', {
          p_order_id: orderId,
          p_item_id: itemId,
          p_done: done,
        }),
      ) as boolean;
    },

    async finishJob(id, ok, error) {
      check(await admin.rpc('finish_job', { p_id: id, p_ok: ok, p_error: error }));
    },

    async requestRefund(orderId, amountPence, reason, actor) {
      const { data, error } = await admin.rpc('request_refund', {
        p_order_id: orderId,
        p_amount: amountPence,
        p_reason: reason,
        p_actor_id: actor.id,
        p_actor_role: actor.role,
      });
      if (error?.code === 'P0002') {
        throw new RefundError('no_payment', 'This order has no card payment to refund.');
      }
      if (error?.code === 'MP002') {
        throw new RefundError('too_much', 'That is more than is left to refund on this order.');
      }
      if (error) throw new Error(`database error ${error.code ?? ''}: ${error.message}`);
      if (!data) return null;
      const row = data as {
        refund_id: string;
        provider: RefundTicket['provider'];
        provider_ref: string;
        amount_pence: number;
        refunded_after_pence: number;
      };
      return {
        refundId: row.refund_id,
        provider: row.provider,
        ref: row.provider_ref,
        amountPence: row.amount_pence,
        refundedAfterPence: row.refunded_after_pence,
      };
    },

    async finishRefund(refundId, ok, error) {
      check(await admin.rpc('finish_refund', { p_refund_id: refundId, p_ok: ok, p_error: error }));
    },

    async isCustomerBlocked(userId) {
      const row = check(
        await admin.from('customer_flags').select('is_blocked').eq('user_id', userId).maybeSingle(),
      );
      return Boolean(row?.is_blocked);
    },

    async setPushToken(orderId, token) {
      check(
        await admin
          .from('order_push_tokens')
          .upsert({ order_id: orderId, token }, { onConflict: 'order_id' }),
      );
    },

    async orderIdForPayment(providerRef) {
      const row = check(
        await admin
          .from('payments')
          .select('order_id')
          .eq('provider_ref', providerRef)
          .maybeSingle(),
      );
      return (row?.order_id as string | undefined) ?? null;
    },

    async getPushToken(orderId) {
      const row = check(
        await admin.from('order_push_tokens').select('token').eq('order_id', orderId).maybeSingle(),
      );
      return (row?.token as string | undefined) ?? null;
    },

    async clearPushToken(orderId) {
      check(await admin.from('order_push_tokens').delete().eq('order_id', orderId));
    },
  };
}
