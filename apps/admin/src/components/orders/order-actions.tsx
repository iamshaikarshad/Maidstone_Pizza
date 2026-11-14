'use client';

import { useState, type FormEvent } from 'react';
import { formatPence, parsePounds, penceToInput } from '@mp/pricing';
import { Button } from '@mp/ui';
import type { AdminOrderDetail } from '@mp/validation';
import { ActionStatus, Field, inputClass, smallButton, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';
import { MOVE_LABELS } from '@/lib/format';

const REFUND_RESULT = {
  done: 'Refunded. The customer has been emailed.',
  pending: 'Refund sent to Stripe. It shows here once Stripe confirms it.',
  needs_review: 'The refund could not be sent. It has been added to To review.',
  none: 'Nothing was left to refund.',
} as const;

export function OrderActions({ order }: { order: AdminOrderDetail }) {
  const api = browserApi();
  const action = useAction();
  const [mode, setMode] = useState<'none' | 'refund' | 'cancel'>('none');
  const [whole, setWhole] = useState(true);
  const [amount, setAmount] = useState(penceToInput(order.refundablePence));
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<string | null>(null);

  const canRefund = order.refundablePence > 0 && order.status !== 'RECEIVED';

  async function refund(event: FormEvent) {
    event.preventDefault();
    const pence = whole ? null : parsePounds(amount);
    if (!whole && (pence === null || pence <= 0 || pence > order.refundablePence)) {
      action.setError(`Enter an amount up to ${formatPence(order.refundablePence)}.`);
      return;
    }
    setResult(null);
    let outcome: keyof typeof REFUND_RESULT = 'none';
    const ok = await action.run(async () => {
      outcome = (await api.admin.refundOrder(order.id, { amountPence: pence, reason })).refund;
    });
    if (ok) {
      setMode('none');
      setReason('');
      setResult(REFUND_RESULT[outcome]);
    }
  }

  async function cancel(event: FormEvent) {
    event.preventDefault();
    setResult(null);
    let outcome: keyof typeof REFUND_RESULT = 'none';
    const ok = await action.run(async () => {
      outcome = (await api.admin.cancelOrder(order.id, reason)).refund;
    });
    if (ok) {
      setMode('none');
      setReason('');
      setResult(order.paidAt ? `Order cancelled. ${REFUND_RESULT[outcome]}` : 'Order cancelled.');
    }
  }

  return (
    <section aria-labelledby="actions-heading" className="rounded-xl border border-ink-900/10 p-4">
      <h2 id="actions-heading" className="text-lg">
        Actions
      </h2>

      <div className="mt-3 flex flex-wrap gap-2">
        {order.allowedMoves.map((to) => (
          <button
            key={to}
            type="button"
            className={smallButton}
            disabled={action.busy}
            onClick={() => {
              setResult(null);
              void action.run(() => api.admin.moveOrder(order.id, to), 'Order updated.');
            }}
          >
            {MOVE_LABELS[to] ?? to}
          </button>
        ))}
        {canRefund && (
          <button
            type="button"
            className={smallButton}
            aria-expanded={mode === 'refund'}
            onClick={() => setMode(mode === 'refund' ? 'none' : 'refund')}
          >
            Refund
          </button>
        )}
        {order.canCancel && (
          <button
            type="button"
            className={smallButton + ' text-red-700'}
            aria-expanded={mode === 'cancel'}
            onClick={() => setMode(mode === 'cancel' ? 'none' : 'cancel')}
          >
            Cancel order
          </button>
        )}
      </div>

      {order.status === 'RECEIVED' && order.refundablePence > 0 && (
        <p className="mt-2 text-sm text-ink-500">
          The kitchen has not accepted this order yet. To give the money back, cancel it.
        </p>
      )}
      {order.allowedMoves.length === 0 && !canRefund && !order.canCancel && (
        <p className="mt-2 text-sm text-ink-500">Nothing more can be done to this order here.</p>
      )}

      {mode === 'refund' && (
        <form onSubmit={refund} className="mt-4 max-w-md space-y-3">
          <fieldset>
            <legend className="text-sm font-semibold">How much?</legend>
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="amount-kind"
                className="size-5 accent-red-500"
                checked={whole}
                onChange={() => setWhole(true)}
              />
              Everything left ({formatPence(order.refundablePence)})
            </label>
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="amount-kind"
                className="size-5 accent-red-500"
                checked={!whole}
                onChange={() => setWhole(false)}
              />
              Part of it
            </label>
          </fieldset>
          {!whole && (
            <Field id="refund-amount" title="Amount (£)">
              <input
                id="refund-amount"
                className={inputClass + ' max-w-40'}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          )}
          <Field id="refund-reason" title="Reason" help="Shown to the customer in their email.">
            <input
              id="refund-reason"
              className={inputClass}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Refunding…' : 'Refund now'}
          </Button>
        </form>
      )}

      {mode === 'cancel' && (
        <form onSubmit={cancel} className="mt-4 max-w-md space-y-3">
          <p className="text-sm">
            {order.paidAt
              ? `This cancels the order and refunds ${formatPence(order.refundablePence)} to the customer.`
              : 'This cancels the order. It was never paid, so there is nothing to refund.'}
          </p>
          <Field id="cancel-reason" title="Reason" help="Shown to the customer in their email.">
            <input
              id="cancel-reason"
              className={inputClass}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={action.busy}>
              {action.busy ? 'Cancelling…' : 'Yes, cancel this order'}
            </Button>
            <button type="button" className={smallButton} onClick={() => setMode('none')}>
              Keep it
            </button>
          </div>
        </form>
      )}

      <div className="mt-3">
        <ActionStatus error={action.error} message={result ?? action.message} />
      </div>
    </section>
  );
}
