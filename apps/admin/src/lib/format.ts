import type { AdminOrderDetail } from '@mp/validation';

// Display helpers for the admin portal. Times are always shown in shop time.

export const SHOP_TIMEZONE = 'Europe/London';

type Status = AdminOrderDetail['status'];

export const STATUS_LABELS: Record<Status, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  RECEIVED: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Being made',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  COLLECTED: 'Collected',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

/** Badge colour for a status: red needs attention, green is done well, neutral otherwise. */
export function statusTone(status: Status): 'red' | 'green' | 'neutral' {
  if (status === 'RECEIVED') return 'red';
  if (status === 'COMPLETED' || status === 'COLLECTED') return 'green';
  return 'neutral';
}

/** Buttons for moving an order on by hand. */
export const MOVE_LABELS: Partial<Record<Status, string>> = {
  PREPARING: 'Mark as being made',
  READY: 'Mark as ready',
  OUT_FOR_DELIVERY: 'Mark as out for delivery',
  COLLECTED: 'Mark as collected',
  COMPLETED: 'Mark as completed',
};

export const CHANNEL_LABELS: Record<string, string> = {
  web: 'Website',
  app: 'App',
  phone: 'Phone',
  uber_eats: 'Uber Eats',
  just_eat: 'Just Eat',
  deliveroo: 'Deliveroo',
};

const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHOP_TIMEZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const dateTimeYear = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHOP_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const dateOnly = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "14 Nov, 18:05", with the year when it is not this year. */
export function formatDateTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  return date.getUTCFullYear() === now.getUTCFullYear()
    ? dateTime.format(date)
    : dateTimeYear.format(date);
}

/** "Sat 14 Nov 2026" for a "YYYY-MM-DD" date. */
export function formatDay(day: string): string {
  return dateOnly.format(new Date(`${day}T00:00:00Z`));
}

/** Today's date in shop time, as "YYYY-MM-DD". */
export function shopToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** "YYYY-MM-DD" a number of days from `day`. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Readable names for audit log tables. */
export const ENTITY_LABELS: Record<string, string> = {
  menu_items: 'Menu items',
  item_variants: 'Sizes and prices',
  categories: 'Categories',
  options: 'Bases and toppings',
  option_groups: 'Option groups',
  option_prices: 'Option prices',
  item_allergens: 'Allergens',
  promotions: 'Offers',
  promo_codes: 'Promo codes',
  shop_settings: 'Shop settings',
  opening_hours: 'Opening hours',
  holiday_closures: 'Closures',
  delivery_zones: 'Delivery areas',
  refunds: 'Refunds',
  user_roles: 'Staff access',
  customer_flags: 'Customer blocks and notes',
};

/** Why a payment needs looking at, in plain words. */
export const REVIEW_REASONS: Record<string, string> = {
  amount_mismatch: 'The amount paid did not match the order total. The order was not accepted.',
  paid_after_cancel:
    'Money arrived after the order had been cancelled. Refund it or contact the customer.',
  dispute: 'The customer has disputed the payment with their bank.',
  refund_failed: 'A refund could not be sent. Try again, or refund in the payment dashboard.',
  refund_failed_after_reject: 'A refund after rejecting the order could not be sent.',
  order_confirmation_email: 'Order confirmation email',
  order_status_email: 'Order update email',
};
