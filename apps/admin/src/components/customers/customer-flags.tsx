'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@mp/ui';
import { ActionStatus, Check, Field, inputClass, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';

/** Staff-only block and notes on a customer account. Customers never see these. */
export function CustomerFlags({
  userId,
  blocked: initialBlocked,
  notes: initialNotes,
}: {
  userId: string;
  blocked: boolean;
  notes: string;
}) {
  const api = browserApi();
  const action = useAction();
  const [blocked, setBlocked] = useState(initialBlocked);
  const [notes, setNotes] = useState(initialNotes);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await action.run(() => api.admin.setCustomerFlags(userId, { blocked, notes }), 'Saved.');
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Check checked={blocked} onChange={setBlocked}>
        Stop this account ordering online
      </Check>
      <p className="text-xs text-ink-500">
        They can still sign in and see past orders. Checkout tells them to call the shop.
      </p>
      <Field id="staff-notes" title="Staff notes" help="Only staff can see these.">
        <textarea
          id="staff-notes"
          className={inputClass + ' min-h-24 py-2'}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={action.busy}>
          Save
        </Button>
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </form>
  );
}
