import type {
  AdminOrderRow,
  Closure,
  CustomerRow,
  OpeningHours,
  SaveZoneInput,
  ShopSettings,
  StaffMember,
  Zone,
} from '@mp/validation';
import { randomUUID } from 'node:crypto';
import type { AdminStore, StoredOrderDetail } from './admin-store';
import { ORDERS_PAGE_SIZE } from './admin-store';
import { StoreError } from './menu-store';
import type { FakeOrders } from './order-fixtures';

// In-memory admin store for API tests. Built on the fake order store, so the
// admin views show the orders, payments and refunds the tests create. Not used
// at runtime; the SQL behind the real store is tested in supabase/tests/006.

const isManagerToken = (token: string) => /^(manager|admin):/.test(token);

export interface FakeAdmin extends AdminStore {
  settings: ShopSettings;
  hours: OpeningHours;
  closures: Closure[];
  zones: Zone[];
  staff: StaffMember[];
  /** Emails with an account, who can be given a staff role. */
  accounts: Map<string, string>;
  notes: Map<string, string>;
}

export function fakeAdminStore(fake?: FakeOrders): FakeAdmin {
  const settings: ShopSettings = {
    shopName: 'Maidstone Pizza',
    orderingPaused: false,
    pausedMessage: '',
    busyMode: false,
    busyExtraMinutes: 15,
    collectionMinutes: 20,
    deliveryMinutes: 45,
    slotMinutes: 15,
    maxScheduleDays: 2,
    tipsEnabled: true,
    pendingPaymentMinutes: 30,
  };
  const hours: OpeningHours = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    opens: '16:00',
    closes: '23:00',
    isClosed: false,
  }));
  const closures: Closure[] = [];
  const zones: Zone[] = [];
  const staff: StaffMember[] = [];
  const accounts = new Map<string, string>();
  const notes = new Map<string, string>();

  const allOrders = () => [...(fake?.orders.values() ?? [])];
  const paymentsOf = (orderId: string) =>
    [...(fake?.payments.values() ?? [])].filter((p) => p.orderId === orderId);

  const toRow = (o: ReturnType<typeof allOrders>[number]): AdminOrderRow => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    channel: o.input.channel,
    fulfilment: o.input.fulfilment,
    createdAt: o.createdAt.toISOString(),
    scheduledFor: o.input.scheduledFor,
    paidAt: o.paidAt?.toISOString() ?? null,
    customerName: o.input.customerName,
    postcode: o.input.address?.postcode ?? null,
    totalPence: o.input.totalPence,
    refundedPence: paymentsOf(o.id).reduce((sum, p) => sum + p.refundedPence, 0),
  });

  const requireManager = (token: string) => {
    if (!isManagerToken(token))
      throw new StoreError('forbidden', 'You do not have access to this.');
  };

  const store: FakeAdmin = {
    settings,
    hours,
    closures,
    zones,
    staff,
    accounts,
    notes,

    async listOrders(filter) {
      let rows = allOrders();
      if (filter.statuses.length) rows = rows.filter((o) => filter.statuses.includes(o.status));
      if (!filter.includeUnpaid) rows = rows.filter((o) => o.paidAt !== null);
      if (filter.fromUtc) rows = rows.filter((o) => o.createdAt >= filter.fromUtc!);
      if (filter.toUtc) rows = rows.filter((o) => o.createdAt < filter.toUtc!);
      const q = filter.q?.trim().toLowerCase();
      if (q) {
        const number = /^#?(\d+)$/.exec(q);
        rows = rows.filter((o) =>
          number
            ? o.orderNumber === Number(number[1])
            : o.input.customerName.toLowerCase().includes(q) ||
              o.input.customerEmail.toLowerCase().includes(q),
        );
      }
      rows.sort((a, b) => b.orderNumber - a.orderNumber);
      const start = (filter.page - 1) * ORDERS_PAGE_SIZE;
      return { orders: rows.slice(start, start + ORDERS_PAGE_SIZE).map(toRow), total: rows.length };
    },

    async getOrderDetail(id) {
      const o = fake?.orders.get(id);
      if (!o) return null;
      const payments = paymentsOf(id);
      const refunds = (fake?.refunds ?? []).filter((r) => r.orderId === id);
      const payment = payments.find((p) =>
        ['succeeded', 'partially_refunded', 'refunded'].includes(p.status),
      );
      const reserved = refunds
        .filter((r) => r.status !== 'failed')
        .reduce((sum, r) => sum + r.amountPence, 0);
      const detail: StoredOrderDetail = {
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        channel: o.input.channel,
        fulfilment: o.input.fulfilment,
        createdAt: o.createdAt.toISOString(),
        scheduledFor: o.input.scheduledFor,
        estimatedReadyAt: o.estimatedReadyAt,
        paidAt: o.paidAt?.toISOString() ?? null,
        customer: {
          name: o.input.customerName,
          email: o.input.customerEmail,
          phone: o.input.customerPhone,
          userId: o.input.userId,
        },
        address: o.input.address,
        notes: o.input.notes,
        rejectReason: o.rejectReason,
        items: o.input.items.map((item) => ({
          name: item.name,
          variantName: item.variantName,
          quantity: item.quantity,
          lineTotalPence: item.lineTotalPence,
          discountPence: item.discountPence,
          notes: item.notes,
          allergens: item.allergens,
          allergensConfirmed: item.allergensConfirmed,
          options: item.options.map((opt) => ({
            groupName: opt.groupName,
            name: opt.name,
            pricePence: opt.pricePence,
          })),
        })),
        subtotalPence: o.input.subtotalPence,
        discountPence: o.input.discountPence,
        deliveryFeePence: o.input.deliveryFeePence,
        tipPence: o.input.tipPence,
        vatPence: o.input.vatPence,
        totalPence: o.input.totalPence,
        promotions: [],
        payments: payments.map((p) => ({
          provider: p.provider,
          ref: p.ref,
          amountPence: p.amountPence,
          refundedPence: p.refundedPence,
          status: p.status,
          disputed: false,
          createdAt: o.createdAt.toISOString(),
        })),
        refunds: refunds.map((r) => ({
          id: r.id,
          amountPence: r.amountPence,
          reason: r.reason,
          status: r.status,
          error: null,
          requestedBy: r.actor ? `${r.actor}@example.test` : null,
          createdAt: o.createdAt.toISOString(),
        })),
        timeline: o.events.map((e) => ({
          status: e.status,
          at: e.at,
          actor: e.actor ?? null,
          actorRole: null,
          reason: null,
        })),
        refundablePence: payment
          ? Math.max(0, payment.amountPence - Math.max(payment.refundedPence, reserved))
          : 0,
      };
      return detail;
    },

    async countOrders(statuses) {
      return allOrders().filter((o) => statuses.includes(o.status)).length;
    },

    async listReviews() {
      const jobs = fake?.jobs ?? [];
      const toItem = (j: (typeof jobs)[number]) => {
        const orderId = typeof j.payload.order_id === 'string' ? j.payload.order_id : null;
        return {
          id: j.id,
          kind: j.kind,
          status: j.status,
          orderId,
          orderNumber: orderId ? (fake?.orders.get(orderId)?.orderNumber ?? null) : null,
          reason: typeof j.payload.reason === 'string' ? j.payload.reason : j.kind,
          detail: typeof j.payload.detail === 'string' ? j.payload.detail : null,
          attempts: 0,
          lastError: null,
          createdAt: new Date(0).toISOString(),
        };
      };
      return {
        payments: jobs
          .filter((j) => j.kind === 'payment_review' && j.status === 'pending')
          .map(toItem),
        failedJobs: jobs
          .filter((j) => j.kind !== 'payment_review' && j.status === 'failed')
          .map(toItem),
      };
    },

    async resolveReview(id, note, actor) {
      const job = fake?.jobs.find(
        (j) => j.id === id && j.kind === 'payment_review' && j.status === 'pending',
      );
      if (!job) return false;
      job.status = 'done';
      job.payload = { ...job.payload, resolved_note: note, resolved_by: actor.id };
      return true;
    },

    async retryJob(id) {
      const job = fake?.jobs.find(
        (j) => j.id === id && j.status === 'failed' && j.kind !== 'payment_review',
      );
      if (!job) return false;
      job.status = 'pending';
      return true;
    },

    async getSettings() {
      return {
        settings: { ...settings },
        hours: hours.map((h) => ({ ...h })),
        closures: [...closures],
        zones: zones.map((z) => ({ ...z })),
        timezone: 'Europe/London',
      };
    },

    async saveSettings(token, next) {
      requireManager(token);
      Object.assign(settings, next);
    },

    async saveHours(token, next) {
      requireManager(token);
      hours.splice(0, hours.length, ...next);
    },

    async addClosure(token, closure) {
      requireManager(token);
      const index = closures.findIndex((c) => c.date === closure.date);
      if (index >= 0) closures[index] = closure;
      else closures.push(closure);
    },

    async removeClosure(token, date) {
      requireManager(token);
      const index = closures.findIndex((c) => c.date === date);
      if (index < 0) throw new StoreError('not_found', 'Not found.');
      closures.splice(index, 1);
    },

    async saveZone(token, id, zone: SaveZoneInput) {
      requireManager(token);
      if (id) {
        const existing = zones.find((z) => z.id === id);
        if (!existing) throw new StoreError('not_found', 'Not found.');
        Object.assign(existing, zone);
        return id;
      }
      const created = { ...zone, id: randomUUID() };
      zones.push(created);
      return created.id;
    },

    async deleteZone(token, id) {
      requireManager(token);
      const index = zones.findIndex((z) => z.id === id);
      if (index < 0) throw new StoreError('not_found', 'Not found.');
      zones.splice(index, 1);
    },

    async listCustomers(q) {
      const byEmail = new Map<string, CustomerRow>();
      for (const o of allOrders()) {
        const email = o.input.customerEmail.toLowerCase();
        const row = byEmail.get(email) ?? {
          email,
          userId: o.input.userId,
          name: o.input.customerName,
          phone: o.input.customerPhone,
          orders: 0,
          spentPence: 0,
          lastOrderAt: null,
          blocked: o.input.userId ? (fake?.blocked.has(o.input.userId) ?? false) : false,
          marketingOptIn: false,
        };
        if (o.paidAt) {
          row.orders += 1;
          row.spentPence += o.input.totalPence;
          row.lastOrderAt = o.createdAt.toISOString();
        }
        byEmail.set(email, row);
      }
      const term = q?.trim().toLowerCase();
      const customers = [...byEmail.values()].filter(
        (c) => !term || c.email.includes(term) || c.name.toLowerCase().includes(term),
      );
      return { customers, total: customers.length };
    },

    async getCustomer(email) {
      const { customers } = await store.listCustomers(email, 1);
      const match = customers.find((c) => c.email === email.toLowerCase());
      if (!match) return null;
      const orders = allOrders()
        .filter((o) => o.input.customerEmail.toLowerCase() === match.email)
        .map(toRow);
      return {
        ...match,
        accountCreatedAt: null,
        marketingOptInAt: null,
        notes: match.userId ? (notes.get(match.userId) ?? '') : '',
        orders,
        stats: {
          orders: match.orders,
          spentPence: match.spentPence,
          refundedPence: orders.reduce((sum, o) => sum + o.refundedPence, 0),
        },
      };
    },

    async setCustomerFlags(token, userId, flags) {
      requireManager(token);
      if (flags.blocked) fake?.blocked.add(userId);
      else fake?.blocked.delete(userId);
      notes.set(userId, flags.notes);
    },

    async listStaff() {
      return staff.map((s) => ({ ...s }));
    },

    async setStaffRole(email, role) {
      const userId = accounts.get(email.toLowerCase());
      if (!userId) {
        throw new StoreError(
          'not_found',
          'No account uses that email. Ask them to create an account on the website first.',
        );
      }
      const current = staff.find((s) => s.userId === userId);
      if (
        current?.role === 'admin' &&
        role !== 'admin' &&
        staff.filter((s) => s.role === 'admin').length <= 1
      ) {
        throw new StoreError('conflict', 'The shop must keep at least one admin.');
      }
      if (!role) {
        staff.splice(staff.indexOf(current!), current ? 1 : 0);
        return;
      }
      if (current) current.role = role;
      else
        staff.push({
          userId,
          email: email.toLowerCase(),
          role,
          grantedAt: new Date(0).toISOString(),
          lastSignInAt: null,
        });
    },

    async salesReport(from, to) {
      const paid = allOrders().filter((o) => o.paidAt !== null);
      const byDay = new Map<string, Record<string, number | string>>();
      for (const o of paid) {
        const day = o.createdAt.toISOString().slice(0, 10);
        if (day < from || day > to) continue;
        const refunded = paymentsOf(o.id).reduce((sum, p) => sum + p.refundedPence, 0);
        const row = byDay.get(day) ?? {
          day,
          orders: 0,
          refunded_orders: 0,
          gross_pence: 0,
          food_pence: 0,
          discount_pence: 0,
          delivery_pence: 0,
          tip_pence: 0,
          vat_pence: 0,
          refunded_pence: 0,
          vat_refunded_pence: 0,
        };
        const add = (key: string, value: number) => {
          row[key] = Number(row[key]) + value;
        };
        add('orders', 1);
        add('refunded_orders', refunded >= o.input.totalPence ? 1 : 0);
        add('gross_pence', o.input.totalPence);
        add('food_pence', o.input.subtotalPence);
        add('discount_pence', o.input.discountPence);
        add('delivery_pence', o.input.deliveryFeePence);
        add('tip_pence', o.input.tipPence);
        add('vat_pence', o.input.vatPence);
        add('refunded_pence', refunded);
        add('vat_refunded_pence', Math.round((o.input.vatPence * refunded) / o.input.totalPence));
        byDay.set(day, row);
      }
      return {
        from,
        to,
        days: [...byDay.values()],
        topItems: [],
        byKind: [],
        byHour: [],
        promotions: [],
      };
    },

    async auditPage() {
      return { entries: [], nextBefore: null };
    },
  };
  return store;
}
