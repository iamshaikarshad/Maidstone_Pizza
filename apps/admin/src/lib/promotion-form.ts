import { formatPence, parsePounds, penceToInput } from '@mp/pricing';
import type {
  AdminMenu,
  Promotion,
  PromotionReward,
  PromotionScope,
  SavePromotionInput,
} from '@mp/validation';

// Converting between the promotion form (strings, as typed) and the saved
// promotion, plus plain-English summaries. Pure, so it is unit tested.

export type RewardType = PromotionReward['type'];

export const REWARD_LABELS: Record<RewardType, string> = {
  percent_off: 'Percentage off',
  amount_off: 'Amount off',
  buy_x_get_y: 'Buy some, get some free (or cheaper)',
  bundle_price: 'Meal deal / bundle at a fixed price',
  free_item: 'Free item',
  free_delivery: 'Free delivery',
};

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface ScopeForm {
  kind: PromotionScope['kind'];
  categoryIds: string[];
  itemIds: string[];
}

export interface SlotForm {
  label: string;
  scope: ScopeForm;
  quantity: string;
  /** Comma-separated size keys, for example "medium". Blank = any size. */
  sizes: string;
}

export interface PromotionForm {
  name: string;
  description: string;
  status: SavePromotionInput['status'];
  rewardType: RewardType;
  scope: ScopeForm;
  percent: string;
  maxDiscount: string;
  amount: string;
  buy: string;
  get: string;
  getDiscountPercent: string;
  bundlePrice: string;
  slots: SlotForm[];
  freeQuantity: string;
  /** datetime-local values (the shop's local time on this device). */
  startsAt: string;
  endsAt: string;
  days: number[];
  timeFrom: string;
  timeTo: string;
  fulfilment: '' | 'delivery' | 'collection';
  minSpend: string;
  customer: 'anyone' | 'first_order' | 'returning';
  maxRedemptions: string;
  maxPerCustomer: string;
  autoApply: boolean;
  codes: Array<{ code: string; maxRedemptions: string }>;
  priority: string;
  stackingGroup: string;
  exclusive: boolean;
  bannerShow: boolean;
  bannerHeadline: string;
  bannerBody: string;
}

const emptyScope = (): ScopeForm => ({ kind: 'order', categoryIds: [], itemIds: [] });

export function blankForm(): PromotionForm {
  return {
    name: '',
    description: '',
    status: 'draft',
    rewardType: 'percent_off',
    scope: emptyScope(),
    percent: '10',
    maxDiscount: '',
    amount: '',
    buy: '1',
    get: '1',
    getDiscountPercent: '100',
    bundlePrice: '',
    slots: [
      { label: 'Pizzas', scope: { ...emptyScope(), kind: 'categories' }, quantity: '2', sizes: '' },
    ],
    freeQuantity: '1',
    startsAt: '',
    endsAt: '',
    days: [],
    timeFrom: '',
    timeTo: '',
    fulfilment: '',
    minSpend: '',
    customer: 'anyone',
    maxRedemptions: '',
    maxPerCustomer: '',
    autoApply: true,
    codes: [],
    priority: '0',
    stackingGroup: 'default',
    exclusive: false,
    bannerShow: false,
    bannerHeadline: '',
    bannerBody: '',
  };
}

/** ISO time to a datetime-local value in this device's time zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function scopeToForm(scope: PromotionScope): ScopeForm {
  return {
    kind: scope.kind,
    categoryIds: scope.kind === 'categories' ? scope.categoryIds : [],
    itemIds: scope.kind === 'items' ? scope.itemIds : [],
  };
}

function scopeFromForm(scope: ScopeForm): PromotionScope {
  if (scope.kind === 'categories') return { kind: 'categories', categoryIds: scope.categoryIds };
  if (scope.kind === 'items') return { kind: 'items', itemIds: scope.itemIds };
  return { kind: 'order' };
}

export function formFromPromotion(
  promotion: Promotion & {
    status: SavePromotionInput['status'];
    codes: Array<{ code: string; maxRedemptions: number | null }>;
  },
): PromotionForm {
  const form = blankForm();
  const { conditions: c, reward, usage } = promotion.rules;
  Object.assign(form, {
    name: promotion.name,
    description: promotion.description,
    status: promotion.status,
    rewardType: reward.type,
    startsAt: toLocalInput(c.startsAt),
    endsAt: toLocalInput(c.endsAt),
    days: c.daysOfWeek,
    timeFrom: c.timeFrom ?? '',
    timeTo: c.timeTo ?? '',
    fulfilment: c.fulfilment ?? '',
    minSpend: c.minSubtotalPence ? penceToInput(c.minSubtotalPence) : '',
    customer: c.customer,
    maxRedemptions: usage.maxRedemptions?.toString() ?? '',
    maxPerCustomer: usage.maxPerCustomer?.toString() ?? '',
    autoApply: promotion.autoApply,
    codes: promotion.codes.map((code) => ({
      code: code.code,
      maxRedemptions: code.maxRedemptions?.toString() ?? '',
    })),
    priority: String(promotion.priority),
    stackingGroup: promotion.stackingGroup,
    exclusive: promotion.exclusive,
    bannerShow: promotion.banner.show,
    bannerHeadline: promotion.banner.headline,
    bannerBody: promotion.banner.body,
  });
  switch (reward.type) {
    case 'percent_off':
      form.percent = String(reward.percent);
      form.maxDiscount =
        reward.maxDiscountPence === null ? '' : penceToInput(reward.maxDiscountPence);
      form.scope = scopeToForm(reward.scope);
      break;
    case 'amount_off':
      form.amount = penceToInput(reward.amountPence);
      form.scope = scopeToForm(reward.scope);
      break;
    case 'buy_x_get_y':
      form.buy = String(reward.buy);
      form.get = String(reward.get);
      form.getDiscountPercent = String(reward.discountPercent);
      form.scope = scopeToForm(reward.scope);
      break;
    case 'bundle_price':
      form.bundlePrice = penceToInput(reward.pricePence);
      form.slots = reward.slots.map((slot) => ({
        label: slot.label,
        scope: scopeToForm(slot.scope),
        quantity: String(slot.quantity),
        sizes: slot.variantSlugs.join(', '),
      }));
      break;
    case 'free_item':
      form.freeQuantity = String(reward.quantity);
      form.scope = scopeToForm(reward.scope);
      break;
    case 'free_delivery':
      break;
  }
  return form;
}

/** Whole number, or null when blank. NaN for anything else (the schema rejects it). */
function count(value: string): number | null {
  if (value.trim() === '') return null;
  return /^\d+$/.test(value.trim()) ? Number(value) : Number.NaN;
}
/** Pence from a typed price, or null when blank. NaN when it is not a price. */
function money(value: string): number | null {
  if (value.trim() === '') return null;
  return parsePounds(value) ?? Number.NaN;
}

/**
 * Builds the input the API expects. The result is not validated here: pass it
 * through savePromotionSchema, which reports what is wrong in plain words.
 */
export function inputFromForm(form: PromotionForm): unknown {
  let reward: unknown;
  switch (form.rewardType) {
    case 'percent_off':
      reward = {
        type: 'percent_off',
        percent: count(form.percent),
        scope: scopeFromForm(form.scope),
        maxDiscountPence: money(form.maxDiscount),
      };
      break;
    case 'amount_off':
      reward = {
        type: 'amount_off',
        amountPence: money(form.amount),
        scope: scopeFromForm(form.scope),
      };
      break;
    case 'buy_x_get_y':
      reward = {
        type: 'buy_x_get_y',
        buy: count(form.buy),
        get: count(form.get),
        discountPercent: count(form.getDiscountPercent),
        scope: scopeFromForm(form.scope),
      };
      break;
    case 'bundle_price':
      reward = {
        type: 'bundle_price',
        pricePence: money(form.bundlePrice),
        slots: form.slots.map((slot) => ({
          label: slot.label,
          scope: scopeFromForm(slot.scope),
          quantity: count(slot.quantity),
          variantSlugs: slot.sizes
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean),
        })),
      };
      break;
    case 'free_item':
      reward = {
        type: 'free_item',
        scope: scopeFromForm(form.scope),
        quantity: count(form.freeQuantity),
      };
      break;
    case 'free_delivery':
      reward = { type: 'free_delivery' };
      break;
  }

  const toIso = (local: string) => (local ? new Date(local).toISOString() : null);
  return {
    name: form.name,
    description: form.description,
    status: form.status,
    priority: count(form.priority) ?? 0,
    stackingGroup: form.stackingGroup || 'default',
    exclusive: form.exclusive,
    autoApply: form.autoApply,
    rules: {
      conditions: {
        startsAt: toIso(form.startsAt),
        endsAt: toIso(form.endsAt),
        daysOfWeek: [...form.days].sort(),
        timeFrom: form.timeFrom || null,
        timeTo: form.timeTo || null,
        fulfilment: form.fulfilment || null,
        channels: [],
        minSubtotalPence: money(form.minSpend) ?? 0,
        customer: form.customer,
      },
      reward,
      usage: {
        maxRedemptions: count(form.maxRedemptions),
        maxPerCustomer: count(form.maxPerCustomer),
      },
    },
    banner: { show: form.bannerShow, headline: form.bannerHeadline, body: form.bannerBody },
    codes: form.autoApply
      ? []
      : form.codes
          .filter((c) => c.code.trim())
          .map((c) => ({ code: c.code, maxRedemptions: count(c.maxRedemptions) })),
  };
}

/** Turns a schema error path into words for the form. */
export function describeIssuePath(path: PropertyKey[]): string {
  const key = path.map(String).join('.');
  const known: Array<[RegExp, string]> = [
    [/^name$/, 'Name'],
    [/^codes/, 'Codes'],
    [/^banner\.headline$/, 'Banner headline'],
    [/conditions\.(timeFrom|timeTo)/, 'Time of day'],
    [/conditions\.(startsAt|endsAt)/, 'Dates'],
    [/conditions\.minSubtotalPence/, 'Minimum spend'],
    [/usage/, 'Usage limits'],
    [/reward\.percent/, 'Percentage'],
    [/reward\.maxDiscountPence/, 'Most it can take off'],
    [/reward\.amountPence/, 'Amount'],
    [/reward\.pricePence/, 'Deal price'],
    [/reward\.slots/, 'What is in the deal'],
    [/reward\.(buy|get|discountPercent)/, 'Buy / get'],
    [/scope/, 'What it applies to'],
    [/stackingGroup/, 'Combining group'],
  ];
  return known.find(([pattern]) => pattern.test(key))?.[1] ?? 'Form';
}

// ---- summaries --------------------------------------------------------------

function scopeWords(scope: PromotionScope, menu: AdminMenu | null): string {
  if (scope.kind === 'order') return 'the whole order';
  if (scope.kind === 'categories') {
    const names = scope.categoryIds.map(
      (id) => menu?.categories.find((c) => c.id === id)?.name ?? 'a removed category',
    );
    return names.join(' or ');
  }
  const items = menu?.categories.flatMap((c) => c.items) ?? [];
  const names = scope.itemIds.map((id) => items.find((i) => i.id === id)?.name ?? 'a removed item');
  return names.length > 3
    ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
    : names.join(', ');
}

export function describeReward(reward: PromotionReward, menu: AdminMenu | null): string {
  switch (reward.type) {
    case 'percent_off':
      return `${reward.percent}% off ${scopeWords(reward.scope, menu)}${
        reward.maxDiscountPence !== null ? `, up to ${formatPence(reward.maxDiscountPence)}` : ''
      }`;
    case 'amount_off':
      return `${formatPence(reward.amountPence)} off ${scopeWords(reward.scope, menu)}`;
    case 'buy_x_get_y':
      return `Buy ${reward.buy}, get ${reward.get} ${
        reward.discountPercent === 100 ? 'free' : `${reward.discountPercent}% off`
      } (${scopeWords(reward.scope, menu)})`;
    case 'bundle_price':
      return `${reward.slots
        .map(
          (s) =>
            `${s.quantity} × ${s.label}${s.variantSlugs.length ? ` (${s.variantSlugs.join('/')})` : ''}`,
        )
        .join(' + ')} for ${formatPence(reward.pricePence)}`;
    case 'free_item':
      return `${reward.quantity} free (${scopeWords(reward.scope, menu)})`;
    case 'free_delivery':
      return 'Free delivery';
  }
}
