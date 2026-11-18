import { createApiClient } from '@mp/api-client';
import { env } from './env';
import { supabase } from './supabase';

/** Long enough for a slow mobile connection; short enough not to spin forever. */
const TIMEOUT_MS = 20_000;

/**
 * fetch with a time limit. When the phone cannot reach the API at all (wrong
 * address, a firewall, a different network), iOS can wait more than a minute
 * before giving up; this turns that into a clear error after 20 seconds.
 */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (__DEV__) {
      // Shows in the Metro terminal: the usual cause is the phone not reaching this address.
      console.warn(`API request failed: ${String(input)}`, error);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

/** The API, called as the signed-in customer when there is one. */
export const api = createApiClient({
  baseUrl: env.EXPO_PUBLIC_API_URL,
  getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  fetch: fetchWithTimeout,
});
