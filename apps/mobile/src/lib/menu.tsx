import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { menuSchema, type Menu } from '@mp/validation';
import { api } from './api';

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
    } catch {
      setError('The menu could not be loaded. Check your connection and try again.');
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
