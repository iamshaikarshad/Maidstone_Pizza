'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '@mp/api-client';
import { Button } from '@mp/ui';
import { savePromotionSchema, type AdminMenu, type AdminPromotion } from '@mp/validation';
import { browserApi } from '@/lib/api-browser';
import {
  DAY_NAMES,
  REWARD_LABELS,
  blankForm,
  describeIssuePath,
  formFromPromotion,
  inputFromForm,
  type PromotionForm,
  type RewardType,
  type ScopeForm,
} from '@/lib/promotion-form';

const input =
  'min-h-11 w-full rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500';
const small = input + ' max-w-32';
const label = 'block text-sm font-semibold';
const hint = 'mt-1 text-xs text-ink-500';
const card = 'rounded-xl border border-ink-900/10 p-4';

function Field({
  id,
  title,
  help,
  children,
}: {
  id: string;
  title: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className={label} htmlFor={id}>
        {title}
      </label>
      {children}
      {help && <p className={hint}>{help}</p>}
    </div>
  );
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        className="size-5 accent-red-500"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}

/** Choose what an offer (or one part of a deal) applies to. */
function ScopePicker({
  id,
  value,
  onChange,
  menu,
  allowOrder,
}: {
  id: string;
  value: ScopeForm;
  onChange: (value: ScopeForm) => void;
  menu: AdminMenu;
  allowOrder: boolean;
}) {
  const toggle = (list: string[], item: string, on: boolean) =>
    on ? [...list, item] : list.filter((x) => x !== item);
  return (
    <div className="space-y-2">
      <select
        id={id}
        className={input}
        value={value.kind}
        onChange={(e) => onChange({ ...value, kind: e.target.value as ScopeForm['kind'] })}
      >
        {allowOrder && <option value="order">The whole order</option>}
        <option value="categories">Whole categories</option>
        <option value="items">Particular items</option>
      </select>
      {value.kind === 'categories' && (
        <div className="flex flex-wrap gap-x-5">
          {menu.categories.map((category) => (
            <Check
              key={category.id}
              checked={value.categoryIds.includes(category.id)}
              onChange={(on) =>
                onChange({ ...value, categoryIds: toggle(value.categoryIds, category.id, on) })
              }
            >
              {category.name}
            </Check>
          ))}
        </div>
      )}
      {value.kind === 'items' && (
        <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-ink-900/10 p-2">
          {menu.categories.map((category) => (
            <fieldset key={category.id}>
              <legend className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                {category.name}
              </legend>
              <div className="flex flex-wrap gap-x-5">
                {category.items.map((item) => (
                  <Check
                    key={item.id}
                    checked={value.itemIds.includes(item.id)}
                    onChange={(on) =>
                      onChange({ ...value, itemIds: toggle(value.itemIds, item.id, on) })
                    }
                  >
                    {item.name}
                  </Check>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}

export function PromotionEditor({
  menu,
  promotion,
}: {
  menu: AdminMenu;
  promotion?: AdminPromotion;
}) {
  const router = useRouter();
  const [form, setForm] = useState<PromotionForm>(() =>
    promotion ? formFromPromotion(promotion) : blankForm(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof PromotionForm>(key: K, value: PromotionForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const type = form.rewardType;
  const scoped = type !== 'free_delivery' && type !== 'bundle_price';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = savePromotionSchema.safeParse(inputFromForm(form));
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      setError(`${describeIssuePath(issue.path)}: ${issue.message}`);
      return;
    }
    setBusy(true);
    try {
      const api = browserApi();
      if (promotion) await api.admin.updatePromotion(promotion.id, parsed.data);
      else await api.admin.createPromotion(parsed.data);
      router.push('/promotions');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Check your connection.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-4 lg:grid-cols-2" noValidate>
      <section className={card + ' space-y-3'}>
        <h2 className="text-lg">The offer</h2>
        <Field id="name" title="Name">
          <input
            id="name"
            className={input}
            value={form.name}
            maxLength={80}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field
          id="description"
          title="Description for customers"
          help="Shown on the Special Offers page."
        >
          <textarea
            id="description"
            className={input + ' min-h-20 py-2'}
            value={form.description}
            maxLength={300}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>
        <Field id="type" title="Type of offer">
          <select
            id="type"
            className={input}
            value={type}
            onChange={(e) => set('rewardType', e.target.value as RewardType)}
          >
            {(Object.keys(REWARD_LABELS) as RewardType[]).map((key) => (
              <option key={key} value={key}>
                {REWARD_LABELS[key]}
              </option>
            ))}
          </select>
        </Field>

        {type === 'percent_off' && (
          <div className="flex flex-wrap gap-4">
            <Field id="percent" title="Percentage off">
              <input
                id="percent"
                className={small}
                inputMode="numeric"
                value={form.percent}
                onChange={(e) => set('percent', e.target.value)}
              />
            </Field>
            <Field id="max" title="Most it can take off (£)" help="Leave blank for no limit.">
              <input
                id="max"
                className={small}
                inputMode="decimal"
                value={form.maxDiscount}
                onChange={(e) => set('maxDiscount', e.target.value)}
              />
            </Field>
          </div>
        )}
        {type === 'amount_off' && (
          <Field id="amount" title="Amount off (£)">
            <input
              id="amount"
              className={small}
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
            />
          </Field>
        )}
        {type === 'buy_x_get_y' && (
          <div className="flex flex-wrap gap-4">
            <Field id="buy" title="Buy">
              <input
                id="buy"
                className={small}
                inputMode="numeric"
                value={form.buy}
                onChange={(e) => set('buy', e.target.value)}
              />
            </Field>
            <Field id="get" title="Get">
              <input
                id="get"
                className={small}
                inputMode="numeric"
                value={form.get}
                onChange={(e) => set('get', e.target.value)}
              />
            </Field>
            <Field
              id="getpct"
              title="At % off"
              help="100 = free. The cheapest items are the discounted ones."
            >
              <input
                id="getpct"
                className={small}
                inputMode="numeric"
                value={form.getDiscountPercent}
                onChange={(e) => set('getDiscountPercent', e.target.value)}
              />
            </Field>
          </div>
        )}
        {type === 'free_item' && (
          <Field
            id="freeq"
            title="How many free"
            help="The cheapest matching items are free. Usually paired with a minimum spend below."
          >
            <input
              id="freeq"
              className={small}
              inputMode="numeric"
              value={form.freeQuantity}
              onChange={(e) => set('freeQuantity', e.target.value)}
            />
          </Field>
        )}

        {scoped && (
          <Field id="scope" title="Applies to">
            <ScopePicker
              id="scope"
              value={form.scope}
              onChange={(scope) => set('scope', scope)}
              menu={menu}
              allowOrder={type === 'percent_off' || type === 'amount_off'}
            />
          </Field>
        )}

        {type === 'bundle_price' && (
          <div className="space-y-3">
            <Field
              id="bprice"
              title="Deal price (£)"
              help="Covers each item's menu price. Extra toppings and stuffed crusts are still charged."
            >
              <input
                id="bprice"
                className={small}
                inputMode="decimal"
                value={form.bundlePrice}
                onChange={(e) => set('bundlePrice', e.target.value)}
              />
            </Field>
            {form.slots.map((slot, index) => {
              const update = (patch: Partial<typeof slot>) =>
                set(
                  'slots',
                  form.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)),
                );
              return (
                <fieldset key={index} className="space-y-2 rounded-lg border border-ink-900/10 p-3">
                  <legend className="px-1 text-sm font-semibold">
                    Part {index + 1} of the deal
                  </legend>
                  <div className="flex flex-wrap gap-3">
                    <Field id={`slot-label-${index}`} title="Shown as">
                      <input
                        id={`slot-label-${index}`}
                        className={input}
                        value={slot.label}
                        onChange={(e) => update({ label: e.target.value })}
                      />
                    </Field>
                    <Field id={`slot-qty-${index}`} title="How many">
                      <input
                        id={`slot-qty-${index}`}
                        className={small}
                        inputMode="numeric"
                        value={slot.quantity}
                        onChange={(e) => update({ quantity: e.target.value })}
                      />
                    </Field>
                    <Field
                      id={`slot-sizes-${index}`}
                      title="Sizes"
                      help="For example: medium. Blank = any."
                    >
                      <input
                        id={`slot-sizes-${index}`}
                        className={small}
                        value={slot.sizes}
                        onChange={(e) => update({ sizes: e.target.value })}
                      />
                    </Field>
                  </div>
                  <ScopePicker
                    id={`slot-scope-${index}`}
                    value={slot.scope}
                    onChange={(scope) => update({ scope })}
                    menu={menu}
                    allowOrder={false}
                  />
                  <button
                    type="button"
                    className="min-h-11 text-sm font-semibold text-red-700 underline disabled:opacity-40"
                    disabled={form.slots.length === 1}
                    onClick={() =>
                      set(
                        'slots',
                        form.slots.filter((_, i) => i !== index),
                      )
                    }
                  >
                    Remove this part
                  </button>
                </fieldset>
              );
            })}
            <button
              type="button"
              className="min-h-11 text-sm font-semibold underline"
              disabled={form.slots.length >= 6}
              onClick={() =>
                set('slots', [
                  ...form.slots,
                  {
                    label: '',
                    scope: { kind: 'categories', categoryIds: [], itemIds: [] },
                    quantity: '1',
                    sizes: '',
                  },
                ])
              }
            >
              Add another part
            </button>
          </div>
        )}
      </section>

      <div className="space-y-4">
        <section className={card + ' space-y-3'}>
          <h2 className="text-lg">When</h2>
          <div className="flex flex-wrap gap-4">
            <Field id="starts" title="Starts" help="Blank = straight away.">
              <input
                id="starts"
                type="datetime-local"
                className={input}
                value={form.startsAt}
                onChange={(e) => set('startsAt', e.target.value)}
              />
            </Field>
            <Field id="ends" title="Ends" help="Blank = no end date.">
              <input
                id="ends"
                type="datetime-local"
                className={input}
                value={form.endsAt}
                onChange={(e) => set('endsAt', e.target.value)}
              />
            </Field>
          </div>
          <fieldset>
            <legend className={label}>Days</legend>
            <div className="flex flex-wrap gap-x-4">
              {DAY_NAMES.map((day, index) => (
                <Check
                  key={day}
                  checked={form.days.includes(index)}
                  onChange={(on) =>
                    set('days', on ? [...form.days, index] : form.days.filter((d) => d !== index))
                  }
                >
                  {day}
                </Check>
              ))}
            </div>
            <p className={hint}>None ticked = every day.</p>
          </fieldset>
          <div className="flex flex-wrap gap-4">
            <Field id="from" title="From time">
              <input
                id="from"
                type="time"
                className={input}
                value={form.timeFrom}
                onChange={(e) => set('timeFrom', e.target.value)}
              />
            </Field>
            <Field
              id="to"
              title="Until time"
              help="Both blank = all day. 22:00 to 02:00 runs past midnight."
            >
              <input
                id="to"
                type="time"
                className={input}
                value={form.timeTo}
                onChange={(e) => set('timeTo', e.target.value)}
              />
            </Field>
          </div>
        </section>

        <section className={card + ' space-y-3'}>
          <h2 className="text-lg">Who and how</h2>
          <div className="flex flex-wrap gap-4">
            <Field id="fulfilment" title="Order type">
              <select
                id="fulfilment"
                className={input}
                value={form.fulfilment}
                onChange={(e) => set('fulfilment', e.target.value as PromotionForm['fulfilment'])}
              >
                <option value="">Delivery and collection</option>
                <option value="delivery">Delivery only</option>
                <option value="collection">Collection only</option>
              </select>
            </Field>
            <Field id="minspend" title="Minimum spend (£)" help="Before any discount.">
              <input
                id="minspend"
                className={small}
                inputMode="decimal"
                value={form.minSpend}
                onChange={(e) => set('minSpend', e.target.value)}
              />
            </Field>
            <Field id="customer" title="Customers">
              <select
                id="customer"
                className={input}
                value={form.customer}
                onChange={(e) => set('customer', e.target.value as PromotionForm['customer'])}
              >
                <option value="anyone">Everyone</option>
                <option value="first_order">First order only (signed in)</option>
                <option value="returning">Returning customers (signed in)</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-4">
            <Field id="maxr" title="Total uses allowed" help="Blank = unlimited.">
              <input
                id="maxr"
                className={small}
                inputMode="numeric"
                value={form.maxRedemptions}
                onChange={(e) => set('maxRedemptions', e.target.value)}
              />
            </Field>
            <Field id="maxc" title="Uses per customer" help="By account or email address.">
              <input
                id="maxc"
                className={small}
                inputMode="numeric"
                value={form.maxPerCustomer}
                onChange={(e) => set('maxPerCustomer', e.target.value)}
              />
            </Field>
          </div>
        </section>

        <section className={card + ' space-y-2'}>
          <h2 className="text-lg">Codes</h2>
          <Check checked={form.autoApply} onChange={(on) => set('autoApply', on)}>
            Applies automatically (no code needed)
          </Check>
          {!form.autoApply && (
            <div className="space-y-2">
              {form.codes.map((code, index) => (
                <div key={index} className="flex flex-wrap items-end gap-2">
                  <Field id={`code-${index}`} title="Code">
                    <input
                      id={`code-${index}`}
                      className={small + ' uppercase'}
                      value={code.code}
                      maxLength={20}
                      onChange={(e) =>
                        set(
                          'codes',
                          form.codes.map((c, i) =>
                            i === index ? { ...c, code: e.target.value } : c,
                          ),
                        )
                      }
                    />
                  </Field>
                  <Field id={`code-max-${index}`} title="Uses">
                    <input
                      id={`code-max-${index}`}
                      className={small}
                      inputMode="numeric"
                      placeholder="Unlimited"
                      value={code.maxRedemptions}
                      onChange={(e) =>
                        set(
                          'codes',
                          form.codes.map((c, i) =>
                            i === index ? { ...c, maxRedemptions: e.target.value } : c,
                          ),
                        )
                      }
                    />
                  </Field>
                  <button
                    type="button"
                    className="min-h-11 text-sm font-semibold text-red-700 underline"
                    onClick={() =>
                      set(
                        'codes',
                        form.codes.filter((_, i) => i !== index),
                      )
                    }
                  >
                    Remove<span className="sr-only"> code {code.code}</span>
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="min-h-11 text-sm font-semibold underline"
                onClick={() => set('codes', [...form.codes, { code: '', maxRedemptions: '' }])}
              >
                Add a code
              </button>
              <p className={hint}>
                3 to 20 letters and numbers. Set Uses to 1 for a single-use code.
              </p>
            </div>
          )}
        </section>

        <section className={card + ' space-y-3'}>
          <h2 className="text-lg">Combining with other offers</h2>
          <div className="flex flex-wrap gap-4">
            <Field id="priority" title="Priority" help="Higher is tried first.">
              <input
                id="priority"
                className={small}
                inputMode="numeric"
                value={form.priority}
                onChange={(e) => set('priority', e.target.value)}
              />
            </Field>
            <Field
              id="group"
              title="Combining group"
              help="Only one offer per group applies. Keep 'default' unless offers should combine."
            >
              <input
                id="group"
                className={input}
                value={form.stackingGroup}
                onChange={(e) => set('stackingGroup', e.target.value)}
              />
            </Field>
          </div>
          <Check checked={form.exclusive} onChange={(on) => set('exclusive', on)}>
            Never combine with any other offer
          </Check>
        </section>

        <section className={card + ' space-y-3'}>
          <h2 className="text-lg">Banner</h2>
          <Check checked={form.bannerShow} onChange={(on) => set('bannerShow', on)}>
            Show a banner on the home page while the offer is on
          </Check>
          {form.bannerShow && (
            <>
              <Field id="bh" title="Headline">
                <input
                  id="bh"
                  className={input}
                  value={form.bannerHeadline}
                  maxLength={80}
                  onChange={(e) => set('bannerHeadline', e.target.value)}
                />
              </Field>
              <Field id="bb" title="Text">
                <input
                  id="bb"
                  className={input}
                  value={form.bannerBody}
                  maxLength={200}
                  onChange={(e) => set('bannerBody', e.target.value)}
                />
              </Field>
            </>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
        <label className="flex items-center gap-2 text-sm font-semibold" htmlFor="status">
          Status
          <select
            id="status"
            className={input + ' w-auto'}
            value={form.status}
            onChange={(e) => set('status', e.target.value as PromotionForm['status'])}
          >
            <option value="draft">Draft (not live)</option>
            <option value="active">Live</option>
            <option value="paused">Paused</option>
          </select>
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : promotion ? 'Save changes' : 'Create offer'}
        </Button>
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      </div>
    </form>
  );
}
