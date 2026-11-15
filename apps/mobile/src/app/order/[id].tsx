import {
  initPaymentSheet,
  initStripe,
  presentPaymentSheet,
  PaymentSheetError,
} from '@stripe/stripe-react-native';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, RefreshControl, ScrollView, View } from 'react-native';
import { ApiError } from '@mp/api-client';
import { formatPence } from '@mp/pricing';
import { STATUS_LABEL, formatWhen, headline, isFinished, progressSteps } from '@mp/types';
import { orderViewSchema, type OrderView } from '@mp/validation';
import { AppText, Button, Card, Heading, Loading, Problem } from '@/components/ui';
import { api } from '@/lib/api';
import { useBasket } from '@/lib/basket';
import { recallPayment, takeBasketClearFor, type PaymentSession } from '@/lib/payment-session';
import { findSavedOrder } from '@/lib/saved-orders';
import { colors, space } from '@/lib/theme';

const SHOP_TIMEZONE = 'Europe/London';
/** How often to check for updates while the order is open on screen. */
const POLL_MS = 15_000;

/** Pays with Stripe's own payment sheet: cards, Apple Pay and Google Pay. */
async function payWithStripe(
  session: PaymentSession,
  order: OrderView,
): Promise<'paid' | 'cancelled' | string> {
  if (!session.clientSecret || !session.publishableKey) return 'Payment could not be started.';
  await initStripe({
    publishableKey: session.publishableKey,
    merchantIdentifier: String(Constants.expoConfig?.extra?.appleMerchantId ?? ''),
    urlScheme: String(Constants.expoConfig?.scheme ?? 'maidstonepizza'),
  });
  const init = await initPaymentSheet({
    merchantDisplayName: 'Maidstone Pizza',
    paymentIntentClientSecret: session.clientSecret,
    returnURL: Linking.createURL('stripe-redirect'),
    defaultBillingDetails: { name: order.customerName },
    applePay: { merchantCountryCode: 'GB' },
    // TODO(credentials): Google Pay test mode until the shop's Google Pay production access is approved.
    googlePay: { merchantCountryCode: 'GB', testEnv: __DEV__ },
    allowsDelayedPaymentMethods: false,
  });
  if (init.error) return init.error.message;
  const result = await presentPaymentSheet();
  if (result.error) {
    return result.error.code === PaymentSheetError.Canceled ? 'cancelled' : result.error.message;
  }
  // The sheet finished, but the order is only marked paid by Stripe's webhook
  // on the server. The screen waits for that.
  return 'paid';
}

export default function OrderScreen() {
  const { id, pay } = useLocalSearchParams<{ id: string; pay?: string }>();
  const basket = useBasket();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payMessage, setPayMessage] = useState<string | null>(null);
  const session = recallPayment(id);
  const autoPayTried = useRef(false);

  useEffect(() => {
    void findSavedOrder(id).then((saved) => setToken(saved?.token ?? null));
  }, [id]);

  const load = useCallback(async () => {
    if (token === undefined) return;
    try {
      setOrder(orderViewSchema.parse(await api.order(id, token)));
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 404
          ? 'This order could not be found on this phone. Sign in with the account you ordered with, or use the link in your confirmation email.'
          : 'Could not load your order. Pull down to try again.',
      );
    }
  }, [id, token]);

  // Check now, then every so often while the screen is open and the order is live.
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const unpaid = order?.status === 'PENDING_PAYMENT';
  useEffect(() => {
    if (order && !unpaid && order.status !== 'CANCELLED' && takeBasketClearFor(order.id))
      basket.clear();
  }, [order, unpaid, basket]);

  const startPayment = useCallback(async () => {
    if (!order || !session || session.provider !== 'stripe') return;
    setPaying(true);
    setPayMessage(null);
    const outcome = await payWithStripe(session, order).catch((e: unknown) =>
      e instanceof Error ? e.message : 'Payment could not be started.',
    );
    setPaying(false);
    if (outcome === 'paid') setPayMessage('Payment sent. Confirming with the shop…');
    else if (outcome !== 'cancelled') setPayMessage(outcome);
    void load();
  }, [order, session, load]);

  // Open the payment sheet straight after checkout.
  useEffect(() => {
    if (pay === '1' && unpaid && session?.provider === 'stripe' && !autoPayTried.current) {
      autoPayTried.current = true;
      void startPayment();
    }
  }, [pay, unpaid, session, startPayment]);

  async function simulate(outcome: 'succeeded' | 'failed') {
    if (!token) return;
    setPaying(true);
    try {
      await api.simulatePayment(id, token, outcome);
      setPayMessage(outcome === 'failed' ? 'The test payment was declined.' : null);
    } catch {
      setPayMessage('The test payment could not be sent.');
    }
    setPaying(false);
    void load();
  }

  if (!order && error) return <Problem message={error} onRetry={load} />;
  if (!order) return <Loading label="Loading your order" />;

  const now = new Date();
  const steps = progressSteps(order.fulfilment);
  const reached = steps.indexOf(order.status);
  const due = order.scheduledFor ?? order.estimatedReadyAt;

  return (
    <ScrollView
      style={{ backgroundColor: colors.cream[100] }}
      contentContainerStyle={{ padding: space.lg, gap: space.lg }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={{ gap: space.xs }} accessible accessibilityLiveRegion="polite">
        <AppText variant="muted">Order #{order.orderNumber}</AppText>
        <AppText variant="title" accessibilityRole="header">
          {headline(order)}
        </AppText>
        {!isFinished(order.status) && !unpaid ? (
          <AppText variant="small">
            {order.fulfilment === 'delivery' ? 'Expected around ' : 'Ready around '}
            {formatWhen(due, SHOP_TIMEZONE, now)}
          </AppText>
        ) : null}
      </View>

      {unpaid ? (
        <Card>
          <Heading>Payment</Heading>
          {session?.provider === 'stripe' ? (
            <Button
              label={paying ? 'Opening payment…' : `Pay ${formatPence(order.totalPence)}`}
              busy={paying}
              onPress={startPayment}
            />
          ) : session?.provider === 'simulator' ? (
            <>
              <AppText variant="small">
                Test mode: no card is needed and no money moves. Choose what happens.
              </AppText>
              <Button
                label="Simulate a successful payment"
                busy={paying}
                onPress={() => simulate('succeeded')}
              />
              <Button
                label="Simulate a declined card"
                variant="outline"
                disabled={paying}
                onPress={() => simulate('failed')}
              />
            </>
          ) : (
            <AppText variant="small">
              The payment for this order was not finished on this phone. Unpaid orders are cancelled
              after a short while, so please place it again from your basket.
            </AppText>
          )}
          {payMessage ? (
            <AppText variant="small" accessibilityRole="alert">
              {payMessage}
            </AppText>
          ) : null}
        </Card>
      ) : null}

      {!unpaid && reached >= 0 ? (
        <Card>
          <Heading>Progress</Heading>
          {steps.map((step, index) => (
            <View key={step} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
              <View
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: index <= reached ? colors.green[500] : colors.ink[300],
                }}
              />
              <AppText variant={index === reached ? 'strong' : 'small'}>
                {STATUS_LABEL[step]}
                {index <= reached ? '' : ' (to come)'}
              </AppText>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Heading>
          {order.fulfilment === 'delivery' ? 'Delivery to' : 'Collection from the shop'}
        </Heading>
        {order.address ? (
          <AppText variant="small">
            {[order.address.line1, order.address.line2, order.address.town, order.address.postcode]
              .filter(Boolean)
              .join(', ')}
          </AppText>
        ) : null}
        {order.scheduledFor ? (
          <AppText variant="small">
            Booked for {formatWhen(order.scheduledFor, SHOP_TIMEZONE, now)}
          </AppText>
        ) : null}
      </Card>

      <Card>
        <Heading>Your order</Heading>
        {order.items.map((item, index) => (
          <View
            key={index}
            style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}
          >
            <View style={{ flex: 1 }}>
              <AppText variant="small">
                {item.quantity} × {item.name} ({item.variantName})
              </AppText>
              {item.options.length ? (
                <AppText variant="muted">{item.options.map((o) => o.name).join(', ')}</AppText>
              ) : null}
            </View>
            <AppText variant="small">{formatPence(item.lineTotalPence)}</AppText>
          </View>
        ))}
        {order.promotions.map((p, i) => (
          <AppText key={i} variant="small" style={{ color: colors.green[500] }}>
            {p.name}: −{formatPence(p.discountPence)}
          </AppText>
        ))}
        {order.deliveryFeePence > 0 ? (
          <AppText variant="small">Delivery {formatPence(order.deliveryFeePence)}</AppText>
        ) : null}
        {order.tipPence > 0 ? (
          <AppText variant="small">Tip {formatPence(order.tipPence)}</AppText>
        ) : null}
        <AppText variant="strong">Total {formatPence(order.totalPence)}</AppText>
        <AppText variant="muted">Includes VAT of {formatPence(order.vatPence)}</AppText>
      </Card>
    </ScrollView>
  );
}
