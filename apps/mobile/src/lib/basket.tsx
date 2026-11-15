import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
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

// The basket is saved on this phone and holds choices only, never prices: the
// API prices it every time, the same rules as the website (packages/pricing).

const STORAGE_KEY = 'mp.basket.v1';

interface BasketValue {
  lines: StoredLine[];
  ready: boolean;
  itemCount: number;
  add(line: BasketLineInput): void;
  setQuantity(key: string, quantity: number): void;
  clear(): void;
}

const BasketContext = createContext<BasketValue | null>(null);

export function BasketProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<StoredLine[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => setLines(parseStoredLines(raw)))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const update = useCallback((change: (current: StoredLine[]) => StoredLine[]) => {
    setLines((current) => {
      const next = change(current);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
        // Storage full: the basket still works until the app closes.
      });
      return next;
    });
  }, []);

  const value = useMemo<BasketValue>(
    () => ({
      lines,
      ready,
      itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
      add: (line) => update((current) => addLine(current, line, Crypto.randomUUID())),
      setQuantity: (key, quantity) => update((current) => setLineQuantity(current, key, quantity)),
      clear: () => update(() => []),
    }),
    [lines, ready, update],
  );

  return <BasketContext.Provider value={value}>{children}</BasketContext.Provider>;
}

export function useBasket(): BasketValue {
  const value = useContext(BasketContext);
  if (!value) throw new Error('useBasket must be used inside <BasketProvider>');
  return value;
}
