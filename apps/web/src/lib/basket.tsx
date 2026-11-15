'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  addLine,
  parseStoredLines,
  setLineQuantity,
  type BasketLineInput,
  type StoredLine,
} from '@mp/pricing';

// The basket lives in this browser only (localStorage) and holds choices, never
// prices: every price shown is worked out from the current menu, and the server
// works it out again at checkout.

const STORAGE_KEY = 'mp.basket.v1';

export type { StoredLine };

interface BasketContextValue {
  lines: StoredLine[];
  /** False until the saved basket has been read (avoids a flash of "empty"). */
  ready: boolean;
  itemCount: number;
  add(line: BasketLineInput): void;
  setQuantity(key: string, quantity: number): void;
  remove(key: string): void;
  clear(): void;
}

const BasketContext = createContext<BasketContextValue | null>(null);

function read(): StoredLine[] {
  try {
    return parseStoredLines(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function BasketProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<StoredLine[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setLines(read());
    setReady(true);
    // Keep several open tabs in step.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setLines(read());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((change: (current: StoredLine[]) => StoredLine[]) => {
    setLines((current) => {
      const next = change(current);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Private browsing or full storage: the basket still works for this visit.
      }
      return next;
    });
  }, []);

  const value = useMemo<BasketContextValue>(
    () => ({
      lines,
      ready,
      itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
      add(line) {
        update((current) => addLine(current, line, crypto.randomUUID()));
      },
      setQuantity(key, quantity) {
        update((current) => setLineQuantity(current, key, quantity));
      },
      remove(key) {
        update((current) => current.filter((l) => l.key !== key));
      },
      clear() {
        update(() => []);
      },
    }),
    [lines, ready, update],
  );

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket(): BasketContextValue {
  const value = useContext(BasketContext);
  if (!value) throw new Error('useBasket must be used inside <BasketProvider>');
  return value;
}
