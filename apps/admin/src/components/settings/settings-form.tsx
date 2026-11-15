'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@mp/ui';
import { shopSettingsSchema, type ShopSettings } from '@mp/validation';
import { ActionStatus, Check, Field, inputClass, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';

const number = inputClass + ' max-w-28';

export function SettingsForm({ initial }: { initial: ShopSettings }) {
  const api = browserApi();
  const action = useAction();
  const [form, setForm] = useState(initial);
  const set = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function save(next: ShopSettings, message = 'Saved.') {
    const parsed = shopSettingsSchema.safeParse(next);
    if (!parsed.success) {
      action.setError(parsed.error.issues[0]?.message ?? 'Check the highlighted values.');
      return;
    }
    await action.run(() => api.admin.saveSettings(parsed.data), message);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(form);
  }

  /** The pause switch saves straight away: it matters most on a busy night. */
  function togglePause() {
    const next = { ...form, orderingPaused: !form.orderingPaused };
    setForm(next);
    void save(
      next,
      next.orderingPaused ? 'Online ordering is paused.' : 'Online ordering is back on.',
    );
  }

  const minutes = (
    key:
      | 'busyExtraMinutes'
      | 'collectionMinutes'
      | 'deliveryMinutes'
      | 'maxScheduleDays'
      | 'pendingPaymentMinutes',
  ) => ({
    value: String(form[key]),
    onChange: (e: { target: { value: string } }) => set(key, Number(e.target.value || 0)),
  });

  return (
    <form onSubmit={submit} className="mt-6 max-w-2xl space-y-8">
      <section
        aria-labelledby="pause-heading"
        className={
          'rounded-xl border p-4 ' +
          (form.orderingPaused ? 'border-red-500 bg-red-50' : 'border-ink-900/10')
        }
      >
        <h2 id="pause-heading" className="text-lg">
          Online ordering
        </h2>
        <p className="mt-1 text-sm">
          {form.orderingPaused
            ? 'Paused: the website is not taking orders.'
            : 'On: the website takes orders during opening hours.'}
        </p>
        <div className="mt-3">
          <Field
            id="paused-message"
            title="Message for customers while paused"
            help="For example: Back at 7pm, sorry for the wait."
          >
            <input
              id="paused-message"
              className={inputClass}
              maxLength={200}
              value={form.pausedMessage}
              onChange={(e) => set('pausedMessage', e.target.value)}
            />
          </Field>
        </div>
        <div className="mt-3">
          <Button
            type="button"
            variant={form.orderingPaused ? 'secondary' : 'primary'}
            disabled={action.busy}
            onClick={togglePause}
          >
            {form.orderingPaused ? 'Start taking orders' : 'Pause online ordering'}
          </Button>
        </div>
      </section>

      <section aria-labelledby="times-heading" className="space-y-4">
        <h2 id="times-heading" className="text-lg">
          Waiting times
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="collection" title="Collection ready in (minutes)">
            <input
              id="collection"
              type="number"
              min={5}
              max={180}
              className={number}
              {...minutes('collectionMinutes')}
            />
          </Field>
          <Field id="delivery" title="Delivery arrives in (minutes)">
            <input
              id="delivery"
              type="number"
              min={5}
              max={240}
              className={number}
              {...minutes('deliveryMinutes')}
            />
          </Field>
        </div>
        <Check checked={form.busyMode} onChange={(v) => set('busyMode', v)}>
          Busy mode: add extra time to every estimate
        </Check>
        <Field id="busy-extra" title="Extra minutes when busy">
          <input
            id="busy-extra"
            type="number"
            min={0}
            max={180}
            className={number}
            {...minutes('busyExtraMinutes')}
          />
        </Field>
      </section>

      <section aria-labelledby="booking-heading" className="space-y-4">
        <h2 id="booking-heading" className="text-lg">
          Ordering ahead
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="slot" title="Time slots every">
            <select
              id="slot"
              className={number}
              value={form.slotMinutes}
              onChange={(e) =>
                set('slotMinutes', Number(e.target.value) as ShopSettings['slotMinutes'])
              }
            >
              {[5, 10, 15, 20, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </Field>
          <Field id="days-ahead" title="Days ahead customers can book" help="0 means today only.">
            <input
              id="days-ahead"
              type="number"
              min={0}
              max={14}
              className={number}
              {...minutes('maxScheduleDays')}
            />
          </Field>
        </div>
      </section>

      <section aria-labelledby="other-heading" className="space-y-4">
        <h2 id="other-heading" className="text-lg">
          Other
        </h2>
        <Field id="shop-name" title="Shop name" help="Used in emails to customers.">
          <input
            id="shop-name"
            className={inputClass}
            required
            minLength={2}
            maxLength={80}
            value={form.shopName}
            onChange={(e) => set('shopName', e.target.value)}
          />
        </Field>
        <Check checked={form.tipsEnabled} onChange={(v) => set('tipsEnabled', v)}>
          Let customers add a tip for the driver
        </Check>
        <Field
          id="pending"
          title="Cancel unpaid orders after (minutes)"
          help="An order whose card payment is not finished is cancelled after this long."
        >
          <input
            id="pending"
            type="number"
            min={5}
            max={240}
            className={number}
            {...minutes('pendingPaymentMinutes')}
          />
        </Field>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Save settings'}
        </Button>
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </form>
  );
}
