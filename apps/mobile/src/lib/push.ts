import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// App notifications for order updates. Following the SDK 58 notifications
// docs: create the Android channel first (Android 13+ only asks permission once
// a channel exists), ask permission, then get the Expo push token for this
// project. Any failure just means no notifications: ordering never depends on it.

/** Show order updates even while the app is open. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushSetup =
  | { status: 'ready'; token: string }
  | { status: 'denied' }
  | { status: 'unavailable'; reason: string };

export async function setUpPush(): Promise<PushSetup> {
  try {
    if (Platform.OS === 'android') {
      // The API sends with channelId "orders" (apps/api/src/push.ts).
      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Order updates',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted && existing.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return { status: 'denied' };

    const projectId =
      (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ??
      Constants.easConfig?.projectId;
    if (!projectId) {
      // TODO(credentials): set EAS_PROJECT_ID once the Expo project exists.
      return { status: 'unavailable', reason: 'no Expo project id configured' };
    }
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    return { status: 'ready', token };
  } catch (error) {
    return {
      status: 'unavailable',
      reason: error instanceof Error ? error.message : 'unknown',
    };
  }
}
