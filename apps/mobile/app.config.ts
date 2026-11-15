import type { ExpoConfig } from 'expo/config';

// App configuration. Values that differ between machines or environments come
// from environment variables (see .env.example); nothing secret belongs here:
// everything in this file and in EXPO_PUBLIC_ variables ships inside the app.
//
// Brand images come straight from assets/brand: the logo exactly as supplied
// for the splash screen, and the icons generated from it by `pnpm brand:assets`.

const CREAM = '#FBEFD5';
const RED = '#BF2F21';

// TODO(credentials): the store identifiers below are placeholders until the
// shop's domain and Apple/Google developer accounts exist. They cannot be
// changed after the first store release, so confirm them before then.
const BUNDLE_ID = process.env.APP_BUNDLE_ID ?? 'uk.co.maidstonepizza.app';
// TODO(credentials): created by `eas init` once there is an Expo account.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID;
// TODO(credentials): Apple Pay merchant ID, registered in the Apple Developer account.
const APPLE_MERCHANT_ID = process.env.APPLE_MERCHANT_ID ?? `merchant.${BUNDLE_ID}`;
// TODO(credentials): Firebase's google-services.json, needed for push on Android
// (public identifiers only; the private service account key goes to Expo, not here).
const GOOGLE_SERVICES_FILE = process.env.GOOGLE_SERVICES_FILE;

const config: ExpoConfig = {
  name: 'Maidstone Pizza',
  slug: 'maidstone-pizza',
  version: '1.0.0',
  orientation: 'portrait',
  scheme: 'maidstonepizza',
  // The brand is designed on cream; there is no dark theme yet.
  userInterfaceStyle: 'light',
  icon: '../../assets/brand/generated/mobile/icon-1024.png',
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: true,
    infoPlist: {
      // Stripe's card scanner; Apple's review requires card scanning support.
      NSCameraUsageDescription: 'Use the camera to scan your bank card at checkout.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: BUNDLE_ID,
    ...(GOOGLE_SERVICES_FILE ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    adaptiveIcon: {
      foregroundImage: '../../assets/brand/generated/mobile/adaptive-foreground.png',
      backgroundColor: CREAM,
    },
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: CREAM,
        image: '../../assets/brand/maidstone-pizza-logo.png',
        imageWidth: 240,
        resizeMode: 'contain',
      },
    ],
    'expo-secure-store',
    [
      '@stripe/stripe-react-native',
      { merchantIdentifier: APPLE_MERCHANT_ID, enableGooglePay: true },
    ],
    ['expo-notifications', { color: RED, defaultChannel: 'orders' }],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    appleMerchantId: APPLE_MERCHANT_ID,
  },
};

export default config;
