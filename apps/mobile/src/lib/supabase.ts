import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { env } from './env';
import { chunkedStorage } from './secure-storage';

// Sign-in for the app. Only the publishable key ships in the app; everything
// that needs more goes through the API, which checks the user's token.

export const supabase = createClient(
  env.EXPO_PUBLIC_SUPABASE_URL,
  env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      storage: chunkedStorage(SecureStore),
      autoRefreshToken: true,
      persistSession: true,
      // There is no browser address bar in an app.
      detectSessionInUrl: false,
    },
  },
);

// Refresh the session only while the app is on screen (Supabase's guidance for
// React Native). Registered once, when this module first loads.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
