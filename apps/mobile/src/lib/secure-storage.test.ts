import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, chunkedStorage, type KeyValueStore } from './secure-storage';

function memoryStore() {
  const data = new Map<string, string>();
  const store: KeyValueStore = {
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => {
      if (value.length > 2048) throw new Error('too big for old iOS');
      data.set(key, value);
    },
    deleteItemAsync: async (key) => {
      data.delete(key);
    },
  };
  return { data, store };
}

describe('chunked secure storage', () => {
  it('stores a large session in pieces and reads it back', async () => {
    const { data, store } = memoryStore();
    const storage = chunkedStorage(store);
    const session = JSON.stringify({ access_token: 'x'.repeat(5000), user: { id: 'u1' } });
    await storage.setItem('sb-abc-auth-token', session);
    expect(await storage.getItem('sb-abc-auth-token')).toBe(session);
    expect(data.get('sb-abc-auth-token.n')).toBe(String(Math.ceil(session.length / CHUNK_SIZE)));
  });

  it('leaves no stale pieces when a value shrinks or is removed', async () => {
    const { data, store } = memoryStore();
    const storage = chunkedStorage(store);
    await storage.setItem('k', 'y'.repeat(3000));
    await storage.setItem('k', 'short');
    expect(await storage.getItem('k')).toBe('short');
    expect([...data.keys()].sort()).toEqual(['k.0', 'k.n']);
    await storage.removeItem('k');
    expect(data.size).toBe(0);
    expect(await storage.getItem('k')).toBeNull();
  });

  it('treats a half-written value as missing', async () => {
    const { data, store } = memoryStore();
    const storage = chunkedStorage(store);
    await storage.setItem('k', 'z'.repeat(2000));
    data.delete('k.1');
    expect(await storage.getItem('k')).toBeNull();
  });
});
