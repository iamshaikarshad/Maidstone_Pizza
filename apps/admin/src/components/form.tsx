'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ApiError } from '@mp/api-client';

// Small shared pieces for admin forms.

export const inputClass =
  'min-h-11 w-full rounded-lg border border-ink-900/20 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500';
export const labelClass = 'block text-sm font-semibold';
export const hintClass = 'mt-1 text-xs text-ink-500';
export const smallButton =
  'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold ring-1 ring-ink-900/15 hover:bg-cream-200 disabled:opacity-50';

export function Field({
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
      <label className={labelClass} htmlFor={id}>
        {title}
      </label>
      {children}
      {help && (
        <p id={`${id}-help`} className={hintClass}>
          {help}
        </p>
      )}
    </div>
  );
}

export function Check({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        className="size-5 accent-red-500"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}

/**
 * Runs a save, shows its error, and refreshes the page's server data after
 * success. `message` is announced to screen readers.
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await work();
      if (done) setMessage(done);
      router.refresh();
      return true;
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'Could not save. Check your connection and try again.',
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, message, run, setError };
}

export function ActionStatus({ error, message }: { error: string | null; message: string | null }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      <p role="status" className="text-sm font-semibold text-green-700">
        {message}
      </p>
    </>
  );
}
