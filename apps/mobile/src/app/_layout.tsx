// One file per weight, so only the four weights used are bundled.
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { PlayfairDisplay_900Black } from '@expo-google-fonts/playfair-display/900Black';
import { handleURLCallback } from '@stripe/stripe-react-native';
import { useFonts } from 'expo-font';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { BasketProvider } from '@/lib/basket';
import { MenuProvider } from '@/lib/menu';
import { SessionProvider } from '@/lib/session';
import { colors, font } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

/**
 * Opens the order a notification is about when it is tapped. Waits until the
 * navigator is on screen: when a tap launches the app, the response arrives
 * while fonts are still loading, and navigating then would throw.
 */
function useNotificationTaps(ready: boolean) {
  const last = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !last) return;
    const orderId = last.notification.request.content.data?.orderId;
    const responseId = last.notification.request.identifier;
    if (typeof orderId === 'string' && handled.current !== responseId) {
      handled.current = responseId;
      router.push({ pathname: '/order/[id]', params: { id: orderId } });
    }
  }, [last, ready]);
}

/**
 * Passes links back from a bank's security check to Stripe, as Stripe's React
 * Native guide asks, so the payment sheet can finish.
 */
function useStripeReturnLinks() {
  useEffect(() => {
    const forward = (url: string | null) => {
      if (url) void handleURLCallback(url).catch(() => false);
    };
    void Linking.getInitialURL().then(forward);
    const subscription = Linking.addEventListener('url', (event) => forward(event.url));
    return () => subscription.remove();
  }, []);
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_600SemiBold,
    DMSans_700Bold,
    PlayfairDisplay_900Black,
  });
  useNotificationTaps(fontsLoaded || !!fontError);
  useStripeReturnLinks();

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hide();
  }, [fontsLoaded, fontError]);
  if (!fontsLoaded && !fontError) return null;

  return (
    <SessionProvider>
      <MenuProvider>
        <BasketProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.cream[100] },
              headerTintColor: colors.ink[900],
              headerTitleStyle: { fontFamily: font.bodyBold },
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: colors.cream[100] },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="item/[id]" options={{ title: '', presentation: 'modal' }} />
            <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
            <Stack.Screen name="order/[id]" options={{ title: 'Your order' }} />
            <Stack.Screen name="sign-in" options={{ title: 'Sign in', presentation: 'modal' }} />
            <Stack.Screen name="stripe-redirect" options={{ headerShown: false }} />
          </Stack>
        </BasketProvider>
      </MenuProvider>
    </SessionProvider>
  );
}
