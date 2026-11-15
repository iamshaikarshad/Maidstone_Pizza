// Keeps the sign-in session in the phone's secure storage (iOS Keychain,
// Android Keystore) rather than plain app storage.
//
// Expo's SecureStore sets no size limit, but older iOS versions refused values
// over about 2048 bytes, and a Supabase session can be larger. So each value is
// split into pieces under that size, stored as "<key>.0", "<key>.1", ..., with
// the number of pieces under "<key>.n". Keys may only use letters, digits,
// ".", "-" and "_", which Supabase's storage keys already do.

/** The part of expo-secure-store this adapter needs, so tests can fake it. */
export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** Characters per piece: well under 2048 bytes even if every character took two. */
export const CHUNK_SIZE = 900;

export function chunkedStorage(store: KeyValueStore) {
  async function count(key: string): Promise<number> {
    const raw = await store.getItemAsync(`${key}.n`);
    const n = raw === null ? 0 : Number(raw);
    return Number.isInteger(n) && n >= 0 && n < 1000 ? n : 0;
  }

  async function removeItem(key: string): Promise<void> {
    const n = await count(key);
    await Promise.all(Array.from({ length: n }, (_, i) => store.deleteItemAsync(`${key}.${i}`)));
    await store.deleteItemAsync(`${key}.n`);
  }

  return {
    async getItem(key: string): Promise<string | null> {
      const n = await count(key);
      if (n === 0) return null;
      const parts = await Promise.all(
        Array.from({ length: n }, (_, i) => store.getItemAsync(`${key}.${i}`)),
      );
      // A missing piece means a half-written value: treat it as signed out.
      if (parts.some((p) => p === null)) return null;
      return parts.join('');
    },

    async setItem(key: string, value: string): Promise<void> {
      await removeItem(key);
      const parts: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_SIZE) parts.push(value.slice(i, i + CHUNK_SIZE));
      await Promise.all(parts.map((part, i) => store.setItemAsync(`${key}.${i}`, part)));
      // Written last, so a value is only readable once every piece is saved.
      await store.setItemAsync(`${key}.n`, String(parts.length));
    },

    removeItem,
  };
}
