import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { menuSchema, type Menu } from '@mp/validation';
import { api } from './api';
import { env } from './env';

// The published menu, fetched when the app opens and again on pull-to-refresh,
// so sold-out items and price changes from the admin portal show up. The API
// re-prices everything at checkout regardless.

interface MenuValue {
  menu: Menu | null;
  loading: boolean;
  error: string | null;
  reload(): Promise<void>;
}

const MenuContext = createContext<MenuValue | null>(null);

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMenu(menuSchema.parse(await api.menu()));
    } catch (e) {
      if (__DEV__) console.warn(`Menu failed to load from ${env.EXPO_PUBLIC_API_URL}`, e);
      setError(
        __DEV__
          ? `The menu could not be loaded from ${env.EXPO_PUBLIC_API_URL}. Open ${env.EXPO_PUBLIC_API_URL}/docs in Safari or Chrome on this phone: if it does not load, the phone cannot reach the API.`
          : 'The menu could not be loaded. Check your connection and try again.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <MenuContext.Provider value={{ menu, loading, error, reload }}>{children}</MenuContext.Provider>
  );
}

export function useMenu(): MenuValue {
  const value = useContext(MenuContext);
  if (!value) throw new Error('useMenu must be used inside <MenuProvider>');
  return value;
}
