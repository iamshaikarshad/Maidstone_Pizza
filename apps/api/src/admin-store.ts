import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminOrderDetail,
  AdminOrderRow,
  AuditEntry,
  Closure,
  CustomerDetail,
  CustomerFlagsInput,
  CustomerRow,
  OpeningHours,
  ReviewItem,
  SaveZoneInput,
  ShopSettings,
  StaffMember,
  Zone,
} from '@mp/validation';
import { StoreError } from './menu-store';

// Data for the admin portal. Reads that show customer details use the secret
// key, behind the API's manager check. Settings and customer flags are written
// with the manager's own token, so RLS and the audit log apply. Refunds and
// role changes go through SQL functions that record the acting staff member.

export const ORDERS_PAGE_SIZE = 50;
export const CUSTOMERS_PAGE_SIZE = 50;
const AUDIT_PAGE_SIZE = 50;

export interface OrderFilter {
  q?: string;
  statuses: string[];
  /** UTC instants bounding created_at. */
  fromUtc?: Date;
  toUtc?: Date;
  /** Include orders that were never paid. */
  includeUnpaid: boolean;
  page: number;
}

/** An order detail before the API works out which actions apply. */
export type StoredOrderDetail = Omit<AdminOrderDetail, 'allowedMoves' | 'canCancel'>;

export interface SalesReportRow {
  from: string;
  to: string;
  days: Array<Record<string, number | string>>;
  topItems: Array<{ name: string; quantity: number; revenue_pence: number }>;
  byKind: Array<{ fulfilment: string; channel: string; orders: number; net_pence: number }>;
  byHour: Array<{ hour: number; orders: number }>;
  promotions: Array<{ name: string; uses: number; discount_pence: number }>;
}

export interface AdminStore {
  listOrders(filter: OrderFilter): Promise<{ orders: AdminOrderRow[]; total: number }>;
  getOrderDetail(id: string): Promise<StoredOrderDetail | null>;
  countOrders(statuses: string[]): Promise<number>;

  listReviews(): Promise<{ payments: ReviewItem[]; failedJobs: ReviewItem[] }>;
  /** False when there is no open payment review with that id. */
  resolveReview(
    id: number,
    note: string,
    actor: { id: string; email: string | null },
  ): Promise<boolean>;
  /** False when there is no failed job with that id. */
  retryJob(id: number): Promise<boolean>;

  getSettings(): Promise<{
    settings: ShopSettings;
    hours: OpeningHours;
    closures: Closure[];
    zones: Zone[];
    timezone: string;
  }>;
  saveSettings(token: string, settings: ShopSettings): Promise<void>;
  saveHours(token: string, hours: OpeningHours): Promise<void>;
  addClosure(token: string, closure: Closure): Promise<void>;
  removeClosure(token: string, date: string): Promise<void>;
  saveZone(token: string, id: string | null, zone: SaveZoneInput): Promise<string>;
  deleteZone(token: string, id: string): Promise<void>;

  listCustomers(
    q: string | undefined,
    page: number,
  ): Promise<{ customers: CustomerRow[]; total: number }>;
  getCustomer(email: string): Promise<CustomerDetail | null>;
  setCustomerFlags(
    token: string,
    userId: string,
    flags: CustomerFlagsInput,
    actorId: string,
  ): Promise<void>;

  listStaff(): Promise<StaffMember[]>;
  /** Throws StoreError not_found (no account) or conflict (last admin). */
  setStaffRole(email: string, role: StaffMember['role'] | null, actorId: string): Promise<void>;

  salesReport(from: string, to: string): Promise<SalesReportRow>;
  auditPage(
    entity: string | undefined,
    before: number | undefined,
  ): Promise<{ entries: AuditEntry[]; nextBefore: number | null }>;
}

// ---- helpers --------------------------------------------------------------------------

type Address = { line1?: string; line2?: string; town?: string; postcode?: string } | null;

function check<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
  if (result.error) {
    throw new Error(`database error ${result.error.code ?? ''}: ${result.error.message}`);
  }
  return result.data;
}

function writeFailed(error: { code?: string; message: string }): Error {
  switch (error.code) {
    case '23505':
      return new StoreError('conflict', 'That already exists.');
    case '42501':
      return new StoreError('forbidden', 'You do not have access to this.');
    case '23514':
    case '22023':
    case '22P02':
      return new StoreError('invalid', 'Some of the details are not valid.');
    default:
      return new Error(`database error ${error.code ?? ''}: ${error.message}`);
  }
}

/** Removes characters that would change the meaning of a PostgREST filter. */
export function cleanSearch(q: string): string {
  return q
    .replace(/[,()*%\\:"'_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** Escapes LIKE wildcards so an email matches only itself. */
function likeExact(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const ROW_COLUMNS =
  'id, order_number, status, channel, fulfilment, created_at, scheduled_for, paid_at, ' +
  'customer_name, address, total_pence, payments(refunded_pence)';

interface OrderRowData {
  id: string;
  order_number: number;
  status: AdminOrderRow['status'];
  channel: AdminOrderRow['channel'];
  fulfilment: AdminOrderRow['fulfilment'];
  created_at: string;
  scheduled_for: string | null;
  paid_at: string | null;
  customer_name: string;
  address: Address;
  total_pence: number;
  payments: Array<{ refunded_pence: number }> | null;
}

function toRow(row: OrderRowData): AdminOrderRow {
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    channel: row.channel,
    fulfilment: row.fulfilment,
    createdAt: row.created_at,
    scheduledFor: row.scheduled_for,
    paidAt: row.paid_at,
    customerName: row.customer_name,
    postcode: row.address?.postcode ?? null,
    totalPence: row.total_pence,
    refundedPence: (row.payments ?? []).reduce((sum, p) => sum + p.refunded_pence, 0),
  };
}

const toAddress = (a: Address) =>
  a
    ? { line1: a.line1 ?? '', line2: a.line2 ?? '', town: a.town ?? '', postcode: a.postcode ?? '' }
    : null;

/** Fields that differ between two audit snapshots. */
export function auditChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): AuditEntry['changes'] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: AuditEntry['changes'] = [];
  for (const field of keys) {
    if (field === 'updated_at' || field === 'created_at') continue;
    const was = before?.[field];
    const now = after?.[field];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    changes.push({ field, before: was ?? null, after: now ?? null });
  }
  return changes;
}

const SETTINGS_TO_DB = (s: ShopSettings) => ({
  shop_name: s.shopName,
  ordering_paused: s.orderingPaused,
  paused_message: s.pausedMessage,
  busy_mode: s.busyMode,
  busy_extra_minutes: s.busyExtraMinutes,
  collection_minutes: s.collectionMinutes,
  delivery_minutes: s.deliveryMinutes,
  slot_minutes: s.slotMinutes,
  max_schedule_days: s.maxScheduleDays,
  tips_enabled: s.tipsEnabled,
  pending_payment_minutes: s.pendingPaymentMinutes,
});

// ---- Supabase implementation -------------------------------------------------------------

export function createAdminStore(config: {
  supabaseUrl: string;
  publishableKey: string;
  /** Secret-key client. Never leaves this service. */
  admin: SupabaseClient;
}): AdminStore {
  const { admin } = config;
  const asUser = (token: string) =>
    createClient(config.supabaseUrl, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

  async function emailsFor(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) return new Map();
    const rows = check(await admin.rpc('user_emails', { p_ids: unique })) as Array<{
      user_id: string;
      email: string;
    }>;
    return new Map((rows ?? []).map((r) => [r.user_id, r.email]));
  }

  async function orderNumbers(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = check(await admin.from('orders').select('id, order_number').in('id', ids));
    return new Map((rows ?? []).map((r) => [r.id as string, r.order_number as number]));
  }

  async function jobsToReviews(rows: Array<Record<string, unknown>>): Promise<ReviewItem[]> {
    const orderIds = rows
      .map((r) => (r.payload as Record<string, unknown>)?.order_id)
      .filter((id): id is string => typeof id === 'string');
    const numbers = await orderNumbers([...new Set(orderIds)]);
    return rows.map((r) => {
      const payload = (r.payload ?? {}) as Record<string, unknown>;
      const orderId = typeof payload.order_id === 'string' ? payload.order_id : null;
      return {
        id: r.id as number,
        kind: r.kind as string,
        status: r.status as ReviewItem['status'],
        orderId,
        orderNumber: orderId ? (numbers.get(orderId) ?? null) : null,
        reason: typeof payload.reason === 'string' ? payload.reason : String(r.kind),
        detail: typeof payload.detail === 'string' ? payload.detail : null,
        attempts: r.attempts as number,
        lastError: (r.last_error as string | null) ?? null,
        createdAt: r.created_at as string,
      };
    });
  }

  return {
    async listOrders(filter) {
      let query = admin.from('orders').select(ROW_COLUMNS, { count: 'exact' });
      if (filter.statuses.length) query = query.in('status', filter.statuses);
      if (!filter.includeUnpaid) query = query.not('paid_at', 'is', null);
      if (filter.fromUtc) query = query.gte('created_at', filter.fromUtc.toISOString());
      if (filter.toUtc) query = query.lt('created_at', filter.toUtc.toISOString());
      const q = filter.q?.trim();
      if (q) {
        const number = /^#?(\d{1,10})$/.exec(q);
        if (number) {
          query = query.eq('order_number', Number(number[1]));
        } else {
          const term = cleanSearch(q);
          if (term) {
            const like = `%${term}%`;
            query = query.or(
              [
                `customer_name.ilike.${like}`,
                `customer_email.ilike.${like}`,
                `customer_phone.ilike.${like}`,
                `address->>postcode.ilike.${like}`,
              ].join(','),
            );
          }
        }
      }
      const start = (filter.page - 1) * ORDERS_PAGE_SIZE;
      const result = await query
        .order('created_at', { ascending: false })
        .range(start, start + ORDERS_PAGE_SIZE - 1);
      const rows = check(result) as unknown as OrderRowData[];
      return { orders: (rows ?? []).map(toRow), total: result.count ?? 0 };
    },

    async getOrderDetail(id) {
      const row = check(
        await admin
          .from('orders')
          .select(
            'id, order_number, user_id, status, channel, fulfilment, created_at, scheduled_for, ' +
              'estimated_ready_at, paid_at, customer_name, customer_email, customer_phone, address, notes, ' +
              'reject_reason, subtotal_pence, discount_pence, delivery_fee_pence, tip_pence, vat_pence, total_pence, ' +
              'order_items(name, variant_name, quantity, line_total_pence, discount_pence, notes, allergens, ' +
              'allergens_confirmed, sort_order, order_item_options(group_name, name, price_pence, sort_order)), ' +
              'order_status_events(id, to_status, created_at, actor_id, actor_role, reason), ' +
              'promotion_redemptions(id, promotion_name, code, discount_pence, delivery_waived_pence), ' +
              'payments(id, provider, provider_ref, amount_pence, refunded_pence, status, disputed, created_at), ' +
              'refunds(id, payment_id, amount_pence, reason, status, error, requested_by, created_at)',
          )
          .eq('id', id)
          .maybeSingle(),
      ) as unknown as Record<string, unknown> | null;
      if (!row) return null;

      type Item = {
        name: string;
        variant_name: string;
        quantity: number;
        line_total_pence: number;
        discount_pence: number;
        notes: string;
        allergens: Array<{ code: string; mayContain: boolean }> | null;
        allergens_confirmed: boolean;
        sort_order: number;
        order_item_options: Array<{
          group_name: string;
          name: string;
          price_pence: number;
          sort_order: number;
        }>;
      };
      type Event = {
        id: number;
        to_status: AdminOrderDetail['status'];
        created_at: string;
        actor_id: string | null;
        actor_role: string | null;
        reason: string | null;
      };
      type Payment = {
        id: string;
        provider: 'stripe' | 'simulator' | 'cash';
        provider_ref: string;
        amount_pence: number;
        refunded_pence: number;
        status: string;
        disputed: boolean;
        created_at: string;
      };
      type Refund = {
        id: string;
        payment_id: string;
        amount_pence: number;
        reason: string;
        status: 'requested' | 'succeeded' | 'failed';
        error: string | null;
        requested_by: string | null;
        created_at: string;
      };
      type Redemption = {
        id: number;
        promotion_name: string;
        code: string | null;
        discount_pence: number;
        delivery_waived_pence: number;
      };

      const events = [...((row.order_status_events as Event[]) ?? [])].sort((a, b) => a.id - b.id);
      const payments = [...((row.payments as Payment[]) ?? [])].sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
      const refunds = [...((row.refunds as Refund[]) ?? [])].sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
      const emails = await emailsFor([
        ...events.map((e) => e.actor_id),
        ...refunds.map((r) => r.requested_by),
      ]);

      // Mirrors request_refund: the latest refundable payment, less what is
      // refunded or already asked for.
      const refundable = [...payments]
        .reverse()
        .find((p) => ['succeeded', 'partially_refunded', 'refunded'].includes(p.status));
      let refundablePence = 0;
      if (refundable) {
        const reserved = refunds
          .filter((r) => r.payment_id === refundable.id && r.status !== 'failed')
          .reduce((sum, r) => sum + r.amount_pence, 0);
        refundablePence = Math.max(
          0,
          refundable.amount_pence - Math.max(refundable.refunded_pence, reserved),
        );
      }

      return {
        id: row.id as string,
        orderNumber: row.order_number as number,
        status: row.status as AdminOrderDetail['status'],
        channel: row.channel as AdminOrderDetail['channel'],
        fulfilment: row.fulfilment as AdminOrderDetail['fulfilment'],
        createdAt: row.created_at as string,
        scheduledFor: (row.scheduled_for as string | null) ?? null,
        estimatedReadyAt: row.estimated_ready_at as string,
        paidAt: (row.paid_at as string | null) ?? null,
        customer: {
          name: row.customer_name as string,
          email: row.customer_email as string,
          phone: row.customer_phone as string,
          userId: (row.user_id as string | null) ?? null,
        },
        address: toAddress(row.address as Address),
        notes: row.notes as string,
        rejectReason: (row.reject_reason as string | null) ?? null,
        items: [...((row.order_items as Item[]) ?? [])]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((item) => ({
            name: item.name,
            variantName: item.variant_name,
            quantity: item.quantity,
            lineTotalPence: item.line_total_pence,
            discountPence: item.discount_pence,
            notes: item.notes,
            allergens: item.allergens ?? [],
            allergensConfirmed: item.allergens_confirmed,
            options: [...item.order_item_options]
              .sort((a, b) => a.sort_order - b.sort_order)
              .map((o) => ({ groupName: o.group_name, name: o.name, pricePence: o.price_pence })),
          })),
        subtotalPence: row.subtotal_pence as number,
        discountPence: row.discount_pence as number,
        deliveryFeePence: row.delivery_fee_pence as number,
        tipPence: row.tip_pence as number,
        vatPence: row.vat_pence as number,
        totalPence: row.total_pence as number,
        promotions: [...((row.promotion_redemptions as Redemption[]) ?? [])]
          .sort((a, b) => a.id - b.id)
          .map((r) => ({
            name: r.promotion_name,
            code: r.code,
            discountPence: r.discount_pence + r.delivery_waived_pence,
          })),
        payments: payments.map((p) => ({
          provider: p.provider,
          ref: p.provider_ref,
          amountPence: p.amount_pence,
          refundedPence: p.refunded_pence,
          status: p.status,
          disputed: p.disputed,
          createdAt: p.created_at,
        })),
        refunds: refunds.map((r) => ({
          id: r.id,
          amountPence: r.amount_pence,
          reason: r.reason,
          status: r.status,
          error: r.error,
          requestedBy: r.requested_by ? (emails.get(r.requested_by) ?? null) : null,
          createdAt: r.created_at,
        })),
        timeline: events.map((e) => ({
          status: e.to_status,
          at: e.created_at,
          actor: e.actor_id ? (emails.get(e.actor_id) ?? null) : null,
          actorRole: e.actor_role,
          reason: e.reason,
        })),
        refundablePence,
      };
    },

    async countOrders(statuses) {
      const result = await admin
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .in('status', statuses);
      check(result);
      return result.count ?? 0;
    },

    async listReviews() {
      const [open, failed] = await Promise.all([
        admin
          .from('jobs')
          .select('id, kind, status, payload, attempts, last_error, created_at')
          .eq('kind', 'payment_review')
          .in('status', ['pending', 'running'])
          .order('id', { ascending: false })
          .limit(100),
        admin
          .from('jobs')
          .select('id, kind, status, payload, attempts, last_error, created_at')
          .neq('kind', 'payment_review')
          .eq('status', 'failed')
          .order('id', { ascending: false })
          .limit(100),
      ]);
      return {
        payments: await jobsToReviews(check(open) ?? []),
        failedJobs: await jobsToReviews(check(failed) ?? []),
      };
    },

    async resolveReview(id, note, actor) {
      const job = check(
        await admin
          .from('jobs')
          .select('payload')
          .eq('id', id)
          .eq('kind', 'payment_review')
          .in('status', ['pending', 'running'])
          .maybeSingle(),
      );
      if (!job) return false;
      const updated = check(
        await admin
          .from('jobs')
          .update({
            status: 'done',
            payload: {
              ...((job.payload as Record<string, unknown>) ?? {}),
              resolved_by: actor.id,
              resolved_by_email: actor.email,
              resolved_note: note,
              resolved_at: new Date().toISOString(),
            },
          })
          .eq('id', id)
          .in('status', ['pending', 'running'])
          .select('id'),
      );
      return (updated ?? []).length > 0;
    },

    async retryJob(id) {
      const updated = check(
        await admin
          .from('jobs')
          .update({
            status: 'pending',
            attempts: 0,
            last_error: null,
            run_after: new Date().toISOString(),
          })
          .eq('id', id)
          .eq('status', 'failed')
          .neq('kind', 'payment_review')
          .select('id'),
      );
      return (updated ?? []).length > 0;
    },

    async getSettings() {
      const [settings, hours, closures, zones] = await Promise.all([
        admin.from('shop_settings').select('*').single(),
        admin.from('opening_hours').select('weekday, opens, closes, is_closed').order('weekday'),
        admin.from('holiday_closures').select('closed_on, reason').order('closed_on'),
        admin
          .from('delivery_zones')
          .select('id, name, postcode_prefixes, fee_pence, min_order_pence, is_active, sort_order')
          .order('sort_order')
          .order('name'),
      ]);
      const s = check(settings) as Record<string, unknown>;
      return {
        timezone: s.timezone as string,
        settings: {
          shopName: s.shop_name as string,
          orderingPaused: s.ordering_paused as boolean,
          pausedMessage: s.paused_message as string,
          busyMode: s.busy_mode as boolean,
          busyExtraMinutes: s.busy_extra_minutes as number,
          collectionMinutes: s.collection_minutes as number,
          deliveryMinutes: s.delivery_minutes as number,
          slotMinutes: s.slot_minutes as ShopSettings['slotMinutes'],
          maxScheduleDays: s.max_schedule_days as number,
          tipsEnabled: s.tips_enabled as boolean,
          pendingPaymentMinutes: s.pending_payment_minutes as number,
        },
        hours: (check(hours) ?? []).map((h) => ({
          weekday: h.weekday as number,
          opens: String(h.opens).slice(0, 5),
          closes: String(h.closes).slice(0, 5),
          isClosed: h.is_closed as boolean,
        })),
        closures: (check(closures) ?? []).map((c) => ({
          date: String(c.closed_on),
          reason: c.reason as string,
        })),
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

    async saveSettings(token, settings) {
      const { data, error } = await asUser(token)
        .from('shop_settings')
        .update(SETTINGS_TO_DB(settings))
        .eq('id', true)
        .select('id');
      if (error) throw writeFailed(error);
      if (!data?.length) throw new StoreError('forbidden', 'You do not have access to this.');
    },

    async saveHours(token, hours) {
      const { data, error } = await asUser(token)
        .from('opening_hours')
        .upsert(
          hours.map((h) => ({
            weekday: h.weekday,
            opens: h.opens,
            closes: h.closes,
            is_closed: h.isClosed,
          })),
          { onConflict: 'weekday' },
        )
        .select('weekday');
      if (error) throw writeFailed(error);
      if ((data ?? []).length !== 7)
        throw new StoreError('forbidden', 'You do not have access to this.');
    },

    async addClosure(token, closure) {
      const { error } = await asUser(token)
        .from('holiday_closures')
        .upsert({ closed_on: closure.date, reason: closure.reason }, { onConflict: 'closed_on' });
      if (error) throw writeFailed(error);
    },

    async removeClosure(token, date) {
      const { data, error } = await asUser(token)
        .from('holiday_closures')
        .delete()
        .eq('closed_on', date)
        .select('closed_on');
      if (error) throw writeFailed(error);
      if (!data?.length) throw new StoreError('not_found', 'Not found.');
    },

    async saveZone(token, id, zone) {
      const values = {
        name: zone.name,
        postcode_prefixes: zone.postcodePrefixes,
        fee_pence: zone.feePence,
        min_order_pence: zone.minOrderPence,
        is_active: zone.isActive,
        sort_order: zone.sortOrder,
      };
      const db = asUser(token).from('delivery_zones');
      const { data, error } = id
        ? await db.update(values).eq('id', id).select('id')
        : await db.insert(values).select('id');
      if (error) throw writeFailed(error);
      if (!data?.length) throw new StoreError('not_found', 'Not found.');
      return data[0]!.id as string;
    },

    async deleteZone(token, id) {
      const { data, error } = await asUser(token)
        .from('delivery_zones')
        .delete()
        .eq('id', id)
        .select('id');
      if (error) throw writeFailed(error);
      if (!data?.length) throw new StoreError('not_found', 'Not found.');
    },

    async listCustomers(q, page) {
      const rows = check(
        await admin.rpc('customer_directory', {
          p_search: q ? q.slice(0, 80) : null,
          p_limit: CUSTOMERS_PAGE_SIZE,
          p_offset: (page - 1) * CUSTOMERS_PAGE_SIZE,
        }),
      ) as Array<Record<string, unknown>>;
      return {
        total: Number(rows?.[0]?.total_count ?? 0),
        customers: (rows ?? []).map((r) => ({
          email: r.email as string,
          userId: (r.user_id as string | null) ?? null,
          name: r.name as string,
          phone: r.phone as string,
          orders: Number(r.orders),
          spentPence: Number(r.spent_pence),
          lastOrderAt: (r.last_order_at as string | null) ?? null,
          blocked: r.blocked as boolean,
          marketingOptIn: r.marketing_opt_in as boolean,
        })),
      };
    },

    async getCustomer(email) {
      const wanted = email.trim().toLowerCase();
      const matches = check(
        await admin.rpc('customer_directory', { p_search: wanted, p_limit: 200, p_offset: 0 }),
      ) as Array<Record<string, unknown>>;
      const match = (matches ?? []).find((r) => r.email === wanted);
      if (!match) return null;
      const userId = (match.user_id as string | null) ?? null;

      let orderQuery = admin
        .from('orders')
        .select(ROW_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(200);
      orderQuery = userId
        ? orderQuery.or(`user_id.eq.${userId},customer_email.ilike.${likeExact(wanted)}`)
        : orderQuery.ilike('customer_email', likeExact(wanted));
      const [orders, profile, flags] = await Promise.all([
        orderQuery,
        userId
          ? admin
              .from('profiles')
              .select('created_at, marketing_opt_in, marketing_opt_in_at')
              .eq('id', userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        userId
          ? admin
              .from('customer_flags')
              .select('is_blocked, internal_notes')
              .eq('user_id', userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const rows = ((check(orders) ?? []) as unknown as OrderRowData[]).map(toRow);
      const p = check(profile) as Record<string, unknown> | null;
      const f = check(flags) as Record<string, unknown> | null;
      const paid = rows.filter((o) => o.paidAt !== null);
      return {
        email: wanted,
        userId,
        name: match.name as string,
        phone: match.phone as string,
        accountCreatedAt: (p?.created_at as string | undefined) ?? null,
        marketingOptIn: Boolean(p?.marketing_opt_in),
        marketingOptInAt: (p?.marketing_opt_in_at as string | null | undefined) ?? null,
        blocked: Boolean(f?.is_blocked),
        notes: (f?.internal_notes as string | null | undefined) ?? '',
        orders: rows,
        stats: {
          orders: paid.length,
          spentPence: paid.reduce((sum, o) => sum + o.totalPence, 0),
          refundedPence: paid.reduce((sum, o) => sum + o.refundedPence, 0),
        },
      };
    },

    async setCustomerFlags(token, userId, flags, actorId) {
      const { error } = await asUser(token)
        .from('customer_flags')
        .upsert(
          {
            user_id: userId,
            is_blocked: flags.blocked,
            internal_notes: flags.notes || null,
            updated_by: actorId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' },
        );
      if (error) throw writeFailed(error);
    },

    async listStaff() {
      const rows = check(await admin.rpc('staff_members')) as Array<Record<string, unknown>>;
      return (rows ?? [])
        .filter((r) => r.role !== 'customer')
        .map((r) => ({
          userId: r.user_id as string,
          email: r.email as string,
          role: r.role as StaffMember['role'],
          grantedAt: r.granted_at as string,
          lastSignInAt: (r.last_sign_in_at as string | null) ?? null,
        }));
    },

    async setStaffRole(email, role, actorId) {
      const { error } = await admin.rpc('set_staff_role', {
        p_email: email,
        p_role: role,
        p_actor_id: actorId,
      });
      if (error?.code === 'P0002') {
        throw new StoreError(
          'not_found',
          'No account uses that email. Ask them to create an account on the website first.',
        );
      }
      if (error?.code === 'MP003') {
        throw new StoreError('conflict', 'The shop must keep at least one admin.');
      }
      if (error) throw new Error(`database error ${error.code ?? ''}: ${error.message}`);
    },

    async salesReport(from, to) {
      return check(
        await admin.rpc('sales_report', { p_from: from, p_to: to }),
      ) as unknown as SalesReportRow;
    },

    async auditPage(entity, before) {
      let query = admin
        .from('audit_log')
        .select(
          'id, occurred_at, actor_id, actor_role, action, entity, entity_id, before, after, reason',
        )
        .order('id', { ascending: false })
        .limit(AUDIT_PAGE_SIZE + 1);
      if (entity) query = query.eq('entity', entity);
      if (before) query = query.lt('id', before);
      const rows = (check(await query) ?? []) as Array<Record<string, unknown>>;
      const page = rows.slice(0, AUDIT_PAGE_SIZE);
      const emails = await emailsFor(page.map((r) => r.actor_id as string | null));
      return {
        nextBefore: rows.length > AUDIT_PAGE_SIZE ? (page.at(-1)!.id as number) : null,
        entries: page.map((r) => ({
          id: r.id as number,
          at: r.occurred_at as string,
          actor: r.actor_id ? (emails.get(r.actor_id as string) ?? null) : null,
          actorRole: (r.actor_role as string | null) ?? null,
          action: r.action as AuditEntry['action'],
          entity: r.entity as string,
          entityId: (r.entity_id as string | null) ?? null,
          changes: auditChanges(
            r.before as Record<string, unknown> | null,
            r.after as Record<string, unknown> | null,
          ),
          reason: (r.reason as string | null) ?? null,
        })),
      };
    },
  };
}
