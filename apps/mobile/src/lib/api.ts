import { createApiClient } from '@mp/api-client';
import { env } from './env';
import { supabase } from './supabase';

/** The API, called as the signed-in customer when there is one. */
export const api = createApiClient({
  baseUrl: env.EXPO_PUBLIC_API_URL,
  getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
});
