'use client';

import { useState, type FormEvent } from 'react';
import { ActionStatus, inputClass, smallButton, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';

/** Mark a payment problem as dealt with, saying what was done. */
export function ResolveReview({ id }: { id: number }) {
  const api = browserApi();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.admin.resolveReview(id, note))) setOpen(false);
  }

  if (!open) {
    return (
      <button type="button" className={smallButton} onClick={() => setOpen(true)}>
        Mark as dealt with
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div>
        <label htmlFor={`note-${id}`} className="block text-sm font-semibold">
          What did you do?
        </label>
        <input
          id={`note-${id}`}
          className={inputClass + ' w-72'}
          required
          minLength={3}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Refunded in the Stripe dashboard"
        />
      </div>
      <button type="submit" className={smallButton} disabled={action.busy}>
        Save
      </button>
      <button type="button" className={smallButton} onClick={() => setOpen(false)}>
        Back
      </button>
      <ActionStatus error={action.error} message={action.message} />
    </form>
  );
}

/** Put a failed email back in the queue. */
export function RetryJob({ id }: { id: number }) {
  const api = browserApi();
  const action = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={smallButton}
        disabled={action.busy}
        onClick={() => action.run(() => api.admin.retryJob(id), 'Queued to send again.')}
      >
        Try again
      </button>
      <ActionStatus error={action.error} message={action.message} />
    </div>
  );
}
