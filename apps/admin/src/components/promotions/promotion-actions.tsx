'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@mp/api-client';
import type { AdminPromotion } from '@mp/validation';
import { browserApi } from '@/lib/api-browser';

const small =
  'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold ring-1 ring-ink-900/15 hover:bg-cream-200 disabled:opacity-50';

export function PromotionActions({ promotion }: { promotion: AdminPromotion }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const api = browserApi();
  const live = promotion.status === 'active';
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        className={small}
        disabled={busy}
        onClick={() =>
          run(() => api.admin.setPromotionStatus(promotion.id, live ? 'paused' : 'active'))
        }
      >
        {live ? 'Pause' : 'Switch on'}
        <span className="sr-only">: {promotion.name}</span>
      </button>
      {confirming ? (
        <>
          <button
            type="button"
            className={small + ' bg-red-50 text-red-700'}
            disabled={busy}
            onClick={() => run(() => api.admin.deletePromotion(promotion.id))}
          >
            Yes, delete {promotion.name}
          </button>
          <button type="button" className={small} onClick={() => setConfirming(false)}>
            Keep it
          </button>
        </>
      ) : (
        <button type="button" className={small} disabled={busy} onClick={() => setConfirming(true)}>
          Delete<span className="sr-only">: {promotion.name}</span>
        </button>
      )}
      {error && (
        <span role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
