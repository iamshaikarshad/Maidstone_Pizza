import type {
  AdminMenu,
  AdminOrderDetail,
  AdminOrderList,
  AdminPromotion,
  AuditPage,
  Closure,
  CustomerDetail,
  CustomerFlagsInput,
  CustomerList,
  Dashboard,
  OpeningHours,
  ReviewList,
  SalesReport,
  SaveZoneInput,
  SetStaffRoleInput,
  ShopConfiguration,
  ShopSettings,
  StaffMember,
  Promotion,
  SavePromotionInput,
  CategoryPatchInput,
  CheckoutResult,
  DeliveryCheckResult,
  ItemAvailabilityInput,
  KitchenBoard,
  Menu,
  OrderSummary,
  OrderView,
  PricedBasketResponse,
  SaveMenuItemInput,
  SaveMenuOptionInput,
  ShopInfo,
} from '@mp/validation';

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current Supabase access token, if signed in. */
  getAccessToken?: () => Promise<string | null> | string | null;
  fetch?: typeof fetch;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The re-priced basket, sent with price_changed and basket_invalid errors. */
  readonly basket?: PricedBasketResponse;

  constructor(status: number, code: string, message: string, basket?: PricedBasketResponse) {
    super(message);
    this.status = status;
    this.code = code;
    this.basket = basket;
  }
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'ok' | 'down';
  time: string;
}

export interface MeResponse {
  id: string;
  email: string | null;
  role: string;
}

/** What the checkout form sends. Prices are never sent: the server works them out. */
export interface CheckoutRequest {
  lines: Array<{
    itemId: string;
    variantId: string;
    quantity: number;
    selections: Array<{ groupId: string; optionIds: string[] }>;
    notes: string;
  }>;
  fulfilment: 'delivery' | 'collection';
  scheduledFor: string | null;
  customer: { name: string; email: string; phone: string };
  address?: { line1: string; line2: string; town: string; postcode: string };
  notes: string;
  tipPence: number;
  allergenAcknowledged: true;
  expectedTotalPence: number;
  paymentMethod: 'card';
  promoCode?: string;
  /** Defaults to web. */
  channel?: 'web' | 'app';
  /** The app's Expo push token, for updates about this order. */
  pushToken?: string;
}

/** Minimal typed client for apps/api. Endpoints are added phase by phase. */
export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await options.getAccessToken?.();
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (init.body) headers.set('Content-Type', 'application/json');
    const res = await doFetch(`${base}${path}`, { ...init, headers });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
        basket?: PricedBasketResponse;
      } | null;
      throw new ApiError(
        res.status,
        body?.error?.code ?? 'unknown',
        body?.error?.message ?? res.statusText,
        body?.basket,
      );
    }
    return (await res.json()) as T;
  }

  const send = (method: string, body: unknown, headers?: Record<string, string>): RequestInit => ({
    method,
    body: JSON.stringify(body),
    headers,
  });
  /** Builds a query string from the defined values only. */
  const qs = (params: Record<string, string | number | undefined | null>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    }
    const text = search.toString();
    return text ? `?${text}` : '';
  };
  const noStore: RequestInit = { cache: 'no-store' };
  type RefundOutcome = { refund: 'done' | 'pending' | 'needs_review' | 'none' };

  const withToken = (orderToken?: string | null): RequestInit => ({
    cache: 'no-store',
    headers: orderToken ? { 'X-Order-Token': orderToken } : undefined,
  });

  return {
    health: () => request<HealthResponse>('/v1/health'),
    me: () => request<MeResponse>('/v1/me'),
    menu: () => request<Menu>('/v1/menu'),

    /** The server's price for a basket, including offers and an entered promo code. */
    priceBasket: (input: {
      lines: CheckoutRequest['lines'];
      fulfilment: 'delivery' | 'collection';
      postcode?: string;
      tipPence: number;
      promoCode?: string;
      channel?: 'web' | 'app';
    }) => request<PricedBasketResponse>('/v1/basket/price', send('POST', input)),
    /** Offers that apply automatically, with whether each is on right now. */
    promotions: () => request<Array<Promotion & { liveNow: boolean }>>('/v1/promotions'),
    shop: () => request<ShopInfo>('/v1/shop', { cache: 'no-store' }),
    checkDelivery: (postcode: string) =>
      request<DeliveryCheckResult>('/v1/delivery/check', send('POST', { postcode })),
    /**
     * Places an order. Pass the same idempotencyKey when retrying the same
     * attempt, so a double click or a retry cannot create two orders.
     */
    checkout: (input: CheckoutRequest, idempotencyKey: string) =>
      request<CheckoutResult>(
        '/v1/checkout',
        send('POST', input, { 'Idempotency-Key': idempotencyKey }),
      ),
    /** One order. Guests pass the token from their order link. */
    order: (id: string, orderToken?: string | null) =>
      request<OrderView>(`/v1/orders/${id}`, withToken(orderToken)),
    myOrders: () => request<OrderSummary[]>('/v1/me/orders', { cache: 'no-store' }),
    /** Test environments only: pretend the card payment succeeded or failed. */
    simulatePayment: (orderId: string, orderToken: string, outcome: 'succeeded' | 'failed') =>
      request<{ received: boolean; outcome: string }>(
        `/v1/dev/payments/${orderId}/simulate`,
        send('POST', { outcome }, { 'X-Order-Token': orderToken }),
      ),

    /** Kitchen screen. Needs a kitchen, manager or admin token. */
    kitchen: {
      board: () => request<KitchenBoard>('/v1/kitchen/orders', { cache: 'no-store' }),
      accept: (id: string, prepMinutes: number) =>
        request<{ ok: true }>(`/v1/kitchen/orders/${id}/accept`, send('POST', { prepMinutes })),
      reject: (id: string, reason: string) =>
        request<{ ok: true; refund: 'done' | 'pending' | 'needs_review' | 'none' }>(
          `/v1/kitchen/orders/${id}/reject`,
          send('POST', { reason }),
        ),
      setStatus: (
        id: string,
        to: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COLLECTED' | 'COMPLETED',
      ) => request<{ ok: true }>(`/v1/kitchen/orders/${id}/status`, send('POST', { to })),
      setItemDone: (id: string, itemId: string, done: boolean) =>
        request<{ ok: true }>(
          `/v1/kitchen/orders/${id}/items/${itemId}/done`,
          send('POST', { done }),
        ),
    },

    admin: {
      promotions: () => request<AdminPromotion[]>('/v1/admin/promotions', { cache: 'no-store' }),
      createPromotion: (input: SavePromotionInput) =>
        request<{ id: string }>('/v1/admin/promotions', send('POST', input)),
      updatePromotion: (id: string, input: SavePromotionInput) =>
        request<{ id: string }>(`/v1/admin/promotions/${id}`, send('PUT', input)),
      setPromotionStatus: (id: string, status: AdminPromotion['status']) =>
        request<{ ok: true }>(`/v1/admin/promotions/${id}/status`, send('PATCH', { status })),
      deletePromotion: (id: string) =>
        request<{ ok: true }>(`/v1/admin/promotions/${id}`, { method: 'DELETE' }),
      menu: () => request<AdminMenu>('/v1/admin/menu', { cache: 'no-store' }),
      createItem: (input: SaveMenuItemInput) =>
        request<{ id: string }>('/v1/admin/menu/items', send('POST', input)),
      updateItem: (id: string, input: SaveMenuItemInput) =>
        request<{ id: string }>(`/v1/admin/menu/items/${id}`, send('PUT', input)),
      setItemAvailability: (id: string, input: ItemAvailabilityInput) =>
        request<{ ok: true }>(`/v1/admin/menu/items/${id}/availability`, send('PATCH', input)),
      setItemImage: (id: string, imagePath: string | null) =>
        request<{ ok: true }>(`/v1/admin/menu/items/${id}/image`, send('PATCH', { imagePath })),
      deleteItem: (id: string) =>
        request<{ ok: true }>(`/v1/admin/menu/items/${id}`, { method: 'DELETE' }),
      saveOption: (id: string, input: SaveMenuOptionInput) =>
        request<{ ok: true }>(`/v1/admin/menu/options/${id}`, send('PUT', input)),
      updateCategory: (id: string, input: CategoryPatchInput) =>
        request<{ ok: true }>(`/v1/admin/menu/categories/${id}`, send('PATCH', input)),

      dashboard: () => request<Dashboard>('/v1/admin/dashboard', noStore),

      orders: (query: { q?: string; status?: string; from?: string; to?: string; page?: number }) =>
        request<AdminOrderList>(`/v1/admin/orders${qs(query)}`, noStore),
      order: (id: string) => request<AdminOrderDetail>(`/v1/admin/orders/${id}`, noStore),
      refundOrder: (id: string, input: { amountPence: number | null; reason: string }) =>
        request<RefundOutcome>(`/v1/admin/orders/${id}/refund`, send('POST', input)),
      cancelOrder: (id: string, reason: string) =>
        request<RefundOutcome>(`/v1/admin/orders/${id}/cancel`, send('POST', { reason })),
      moveOrder: (id: string, to: AdminOrderDetail['status']) =>
        request<{ ok: true }>(`/v1/admin/orders/${id}/status`, send('POST', { to })),

      reviews: () => request<ReviewList>('/v1/admin/reviews', noStore),
      resolveReview: (id: number, note: string) =>
        request<{ ok: true }>(`/v1/admin/reviews/${id}/resolve`, send('POST', { note })),
      retryJob: (id: number) =>
        request<{ ok: true }>(`/v1/admin/jobs/${id}/retry`, { method: 'POST' }),

      settings: () => request<ShopConfiguration>('/v1/admin/settings', noStore),
      saveSettings: (input: ShopSettings) =>
        request<{ ok: true }>('/v1/admin/settings', send('PUT', input)),
      saveHours: (input: OpeningHours) =>
        request<{ ok: true }>('/v1/admin/settings/hours', send('PUT', input)),
      addClosure: (input: Closure) =>
        request<{ ok: true }>('/v1/admin/settings/closures', send('POST', input)),
      removeClosure: (date: string) =>
        request<{ ok: true }>(`/v1/admin/settings/closures/${date}`, { method: 'DELETE' }),
      createZone: (input: SaveZoneInput) =>
        request<{ id: string }>('/v1/admin/settings/zones', send('POST', input)),
      updateZone: (id: string, input: SaveZoneInput) =>
        request<{ id: string }>(`/v1/admin/settings/zones/${id}`, send('PUT', input)),
      deleteZone: (id: string) =>
        request<{ ok: true }>(`/v1/admin/settings/zones/${id}`, { method: 'DELETE' }),

      customers: (query: { q?: string; page?: number }) =>
        request<CustomerList>(`/v1/admin/customers${qs(query)}`, noStore),
      customer: (email: string) =>
        request<CustomerDetail>(`/v1/admin/customers/detail${qs({ email })}`, noStore),
      setCustomerFlags: (userId: string, input: CustomerFlagsInput) =>
        request<{ ok: true }>(`/v1/admin/customers/${userId}/flags`, send('PUT', input)),

      staff: () => request<StaffMember[]>('/v1/admin/staff', noStore),
      setStaffRole: (input: SetStaffRoleInput) =>
        request<{ ok: true }>('/v1/admin/staff', send('PUT', input)),

      salesReport: (from: string, to: string) =>
        request<SalesReport>(`/v1/admin/reports/sales${qs({ from, to })}`, noStore),
      audit: (query: { entity?: string; before?: number }) =>
        request<AuditPage>(`/v1/admin/audit${qs(query)}`, noStore),
    },
  };
}
export type ApiClient = ReturnType<typeof createApiClient>;
