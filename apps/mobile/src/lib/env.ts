import { mobileEnvSchema, parseEnv } from '@mp/validation';

// Expo inlines EXPO_PUBLIC_ values at build time, but only when each is written
// out in full as process.env.EXPO_PUBLIC_NAME, so they are listed one by one.
export const env = parseEnv(
  mobileEnvSchema,
  {
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_SITE_URL: process.env.EXPO_PUBLIC_SITE_URL,
  },
  'mobile',
);
