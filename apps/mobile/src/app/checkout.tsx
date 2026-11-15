import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@mp/api-client';
import {
  findZone,
  formatPence,
  parsePostcode,
  priceBasket,
  scheduleSlots,
  type Fulfilment,
} from '@mp/pricing';
import { formatWhen } from '@mp/types';
import { shopInfoSchema, type ShopInfo } from '@mp/validation';
import {
  AppText,
  Button,
  Card,
  ChoiceRow,
  Field,
  Heading,
  Loading,
  Problem,
  Screen,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useBasket } from '@/lib/basket';
import { useMenu } from '@/lib/menu';
import { rememberPayment } from '@/lib/payment-session';
import { setUpPush } from '@/lib/push';
import { saveOrder } from '@/lib/saved-orders';
import { useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';
import { useServerPrice } from '@/lib/use-server-price';

const TIP_CHOICES = [0, 100, 200, 300, 500];
/** Time slots shown before "More times". */
const FIRST_SLOTS = 6;

function useShop() {
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setShop(shopInfoSchema.parse(await api.shop()));
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { shop, failed, load };
}

export default function CheckoutScreen() {
  const { shop, failed, load } = useShop();
  const { menu } = useMenu();
  if (failed)
    return <Problem message="We could not reach the shop. Check your connection." onRetry={load} />;
  if (!shop || !menu) return <Loading label="Loading checkout" />;
  return <CheckoutForm shop={shop} menu={menu} />;
}

function CheckoutForm({
  shop,
  menu,
}: {
  shop: ShopInfo;
  menu: NonNullable<ReturnType<typeof useMenu>['menu']>;
}) {
  const basket = useBasket();
  const { session } = useSession();

  const [fulfilment, setFulfilment] = useState<Fulfilment>('collection');
  const [when, setWhen] = useState('');
  const [showAllSlots, setShowAllSlots] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(session?.user.email ?? '');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [town, setTown] = useState('Maidstone');
  const [postcode, setPostcode] = useState('');
  const [notes, setNotes] = useState('');
  const [tipPence, setTipPence] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [codeDraft, setCodeDraft] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [priceNonce, setPriceNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt: a double tap or a retry returns the same order.
  const attemptKey = useRef<string | null>(null);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const slots = useMemo(
    () =>
      scheduleSlots(
        {
          timezone: shop.timezone,
          hours: shop.hours,
          closures: shop.closures,
          orderingPaused: shop.paused,
        },
        now,
        {
          leadMinutes: fulfilment === 'delivery' ? shop.deliveryMinutes : shop.collectionMinutes,
          slotMinutes: shop.slotMinutes,
          maxDays: shop.maxScheduleDays,
        },
      ),
    [shop, now, fulfilment],
  );
  const whenIsValid =
    (when === 'asap' && shop.isOpen) || slots.some((s) => s.toISOString() === when);
  const effectiveWhen = whenIsValid ? when : shop.isOpen ? 'asap' : (slots[0]?.toISOString() ?? '');

  const zone = useMemo(() => {
    if (fulfilment !== 'delivery' || !parsePostcode(postcode)) return undefined;
    const match = findZone(
      shop.zones.map((z, index) => ({ ...z, isActive: true, sortOrder: index })),
      postcode,
    );
    return match
      ? { id: match.id, feePence: match.feePence, minOrderPence: match.minOrderPence }
      : null;
  }, [fulfilment, postcode, shop.zones]);

  const tip = fulfilment === 'delivery' && shop.tipsEnabled ? tipPence : 0;
  const priced = useMemo(
    () => priceBasket(basket.lines, menu, { fulfilment, zone, tipPence: tip }),
    [basket.lines, menu, fulfilment, zone, tip],
  );
  const lines = useMemo(
    () =>
      basket.lines.map(({ itemId, variantId, quantity, selections, notes: n }) => ({
        itemId,
        variantId,
        quantity,
        selections,
        notes: n,
      })),
    [basket.lines],
  );
  const priceRequest = useMemo(
    () =>
      lines.length === 0
        ? null
        : {
            lines,
            fulfilment,
            postcode: fulfilment === 'delivery' && zone !== undefined ? postcode : undefined,
            tipPence: tip,
            promoCode: appliedCode || undefined,
          },
    [lines, fulfilment, zone, postcode, tip, appliedCode],
  );
  const server = useServerPrice(priceRequest, priceNonce);
  const totals = server.basket ?? priced;
  const code = server.upToDate ? server.basket?.promoCode : null;

  const unconfirmed = priced.lines.filter((l) => !l.allergensConfirmed).map((l) => l.name);
  const allergenNames = new Map(menu.allergens.map((a) => [a.code, a.name]));
  const paymentsOff = shop.payments.provider === 'unavailable';
  const nothingBookable = effectiveWhen === '';
  const blockingProblem = priced.problems.find((p) => p.code !== 'postcode_needed');

  async function placeOrder() {
    if (busy) return;
    setError(null);
    if (!priced.ok) return setError(priced.problems[0]?.message ?? 'Please check your basket.');
    if (!server.upToDate || !server.basket) {
      return setError('Still checking your total. Please try again in a moment.');
    }
    if (code?.status === 'invalid')
      return setError('Remove the promo code that is not valid to continue.');
    if (!acknowledged) return setError('Please confirm you have read the allergen information.');

    setBusy(true);
    attemptKey.current ??= Crypto.randomUUID();
    try {
      // Asked here, when it is clearly useful. Saying no changes nothing else.
      const push = await setUpPush();
      const result = await api.checkout(
        {
          lines,
          fulfilment,
          scheduledFor: effectiveWhen === 'asap' ? null : effectiveWhen,
          customer: { name, email, phone },
          address: fulfilment === 'delivery' ? { line1, line2, town, postcode } : undefined,
          notes,
          tipPence: server.basket.tipPence,
          allergenAcknowledged: true,
          expectedTotalPence: server.basket.totalPence,
          paymentMethod: 'card',
          promoCode: code?.status === 'applied' ? appliedCode : undefined,
          channel: 'app',
          ...(push.status === 'ready' ? { pushToken: push.token } : {}),
        },
        attemptKey.current,
      );
      rememberPayment(result);
      await saveOrder({
        id: result.orderId,
        number: result.orderNumber,
        token: result.orderToken,
        placedAt: new Date().toISOString(),
      });
      router.replace({ pathname: '/order/[id]', params: { id: result.orderId, pay: '1' } });
    } catch (e) {
      if (e instanceof ApiError) attemptKey.current = null;
      setError(
        e instanceof ApiError
          ? e.message
          : 'We could not reach the shop. Check your connection and try again.',
      );
      if (
        e instanceof ApiError &&
        ['price_changed', 'basket_invalid', 'promotion_unavailable', 'promo_invalid'].includes(
          e.code,
        )
      ) {
        setPriceNonce((n) => n + 1);
      }
      setBusy(false);
    }
  }

  if (basket.lines.length === 0) {
    return (
      <Screen>
        <AppText>Your basket is empty.</AppText>
        <Button label="See the menu" onPress={() => router.navigate('/')} />
      </Screen>
    );
  }

  const visibleSlots = showAllSlots ? slots : slots.slice(0, FIRST_SLOTS);

  return (
    <Screen
      footer={
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <AppText variant="heading">Total</AppText>
            <AppText variant="heading">{formatPence(totals.totalPence)}</AppText>
          </View>
          {!server.upToDate && !server.failed ? (
            <AppText variant="muted">Checking offers…</AppText>
          ) : null}
          {server.failed ? (
            <AppText variant="small" style={{ color: colors.red[700] }}>
              Could not check your total. Check your connection.
            </AppText>
          ) : null}
          {error ? (
            <AppText variant="small" style={{ color: colors.red[700] }} accessibilityRole="alert">
              {error}
            </AppText>
          ) : null}
          <Button
            label={busy ? 'Placing your order…' : 'Continue to payment'}
            busy={busy}
            disabled={
              paymentsOff ||
              shop.paused ||
              nothingBookable ||
              !priced.ok ||
              !server.upToDate ||
              code?.status === 'invalid'
            }
            onPress={placeOrder}
          />
        </>
      }
    >
      {shop.paused ? (
        <Card style={{ borderColor: colors.red[500] }}>
          <AppText variant="strong" accessibilityRole="alert">
            {shop.pausedMessage || 'We are not taking orders right now. Please try again later.'}
          </AppText>
        </Card>
      ) : null}
      {paymentsOff ? (
        <Card style={{ borderColor: colors.red[500] }}>
          <AppText variant="strong" accessibilityRole="alert">
            Online payment is not set up yet, so orders cannot be placed.
          </AppText>
        </Card>
      ) : null}

      <View
        style={{ gap: space.sm }}
        accessibilityRole="radiogroup"
        accessibilityLabel="Delivery or collection"
      >
        <Heading>Delivery or collection</Heading>
        {(['collection', 'delivery'] as const).map((option) => (
          <ChoiceRow
            key={option}
            single
            label={option === 'collection' ? 'Collection' : 'Delivery'}
            detail={`about ${option === 'collection' ? shop.collectionMinutes : shop.deliveryMinutes} min`}
            selected={fulfilment === option}
            onPress={() => setFulfilment(option)}
          />
        ))}
      </View>

      {fulfilment === 'delivery' ? (
        <View style={{ gap: space.md }}>
          <Field
            label="Postcode"
            value={postcode}
            onChangeText={setPostcode}
            autoCapitalize="characters"
            autoComplete="postal-code"
            textContentType="postalCode"
          />
          <AppText
            variant="small"
            accessibilityRole="text"
            style={
              zone === null
                ? { color: colors.red[700] }
                : zone
                  ? { color: colors.green[500] }
                  : undefined
            }
          >
            {zone === undefined
              ? 'Enter your full postcode to check delivery.'
              : zone === null
                ? 'Sorry, we do not deliver to that postcode. You can still order for collection.'
                : `We deliver there. Delivery ${formatPence(zone.feePence)}, minimum order ${formatPence(zone.minOrderPence)}.`}
          </AppText>
          {/* TODO(credentials): address lookup once an API key is available, as on the website. */}
          <Field
            label="Address line 1"
            value={line1}
            onChangeText={setLine1}
            autoComplete="street-address"
            textContentType="streetAddressLine1"
            maxLength={100}
          />
          <Field
            label="Address line 2 (optional)"
            value={line2}
            onChangeText={setLine2}
            textContentType="streetAddressLine2"
            maxLength={100}
          />
          <Field
            label="Town"
            value={town}
            onChangeText={setTown}
            textContentType="addressCity"
            maxLength={60}
          />
        </View>
      ) : null}

      <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="When">
        <Heading>When</Heading>
        {nothingBookable ? (
          <AppText accessibilityRole="alert" style={{ color: colors.red[700] }}>
            There are no times available to order for at the moment.
          </AppText>
        ) : (
          <>
            {!shop.isOpen ? (
              <AppText variant="small">
                We are closed right now, so choose a time for when we are open.
              </AppText>
            ) : null}
            {shop.isOpen ? (
              <ChoiceRow
                single
                label="As soon as possible"
                selected={effectiveWhen === 'asap'}
                onPress={() => setWhen('asap')}
              />
            ) : null}
            {visibleSlots.map((slot) => (
              <ChoiceRow
                key={slot.toISOString()}
                single
                label={formatWhen(slot.toISOString(), shop.timezone, now)}
                selected={effectiveWhen === slot.toISOString()}
                onPress={() => setWhen(slot.toISOString())}
              />
            ))}
            {!showAllSlots && slots.length > FIRST_SLOTS ? (
              <Button label="More times" variant="outline" onPress={() => setShowAllSlots(true)} />
            ) : null}
          </>
        )}
      </View>

      <View style={{ gap: space.md }}>
        <Heading>Your details</Heading>
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          autoComplete="name"
          textContentType="name"
          maxLength={80}
        />
        <Field
          label="Email"
          hint="For your order confirmation."
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />
        <Field
          label="Phone"
          hint="In case we need to reach you about this order."
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
        />
        <Field
          label="Notes for the shop (optional)"
          value={notes}
          onChangeText={setNotes}
          maxLength={300}
          multiline
        />
      </View>

      {fulfilment === 'delivery' && shop.tipsEnabled ? (
        <View
          style={{ gap: space.sm }}
          accessibilityRole="radiogroup"
          accessibilityLabel="Tip for your driver"
        >
          <Heading>Tip for your driver</Heading>
          {TIP_CHOICES.map((amount) => (
            <ChoiceRow
              key={amount}
              single
              label={amount === 0 ? 'No tip' : formatPence(amount)}
              selected={tipPence === amount}
              onPress={() => setTipPence(amount)}
            />
          ))}
        </View>
      ) : null}

      <Card>
        <Heading>Allergens</Heading>
        {unconfirmed.length > 0 ? (
          <AppText variant="small">
            Allergen information has not been confirmed for: {unconfirmed.join(', ')}. If you or
            anyone you are ordering for has a food allergy or intolerance, please contact the shop
            before ordering.
          </AppText>
        ) : null}
        {priced.lines
          .filter((l) => l.allergensConfirmed)
          .map((l) => (
            <AppText key={l.lineIndex} variant="small">
              {l.name}:{' '}
              {l.allergens.length
                ? l.allergens
                    .map(
                      (a) =>
                        `${a.mayContain ? 'may contain ' : ''}${allergenNames.get(a.code) ?? a.code}`,
                    )
                    .join(', ')
                : 'none of the 14 major allergens'}
            </AppText>
          ))}
        <AppText variant="muted">
          Extra toppings and crusts can add allergens, and everything is prepared in one kitchen.
        </AppText>
        <ChoiceRow
          single={false}
          label="I have read the allergen information above"
          selected={acknowledged}
          onPress={() => setAcknowledged((a) => !a)}
        />
      </Card>

      <Card>
        <Heading>Your order</Heading>
        {priced.lines.map((line) => (
          <View
            key={line.lineIndex}
            style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}
          >
            <AppText variant="small" style={{ flex: 1 }}>
              {line.quantity} × {line.name} ({line.variantName})
            </AppText>
            <AppText variant="small">{formatPence(line.lineTotalPence)}</AppText>
          </View>
        ))}
        <Row label="Subtotal" value={formatPence(totals.subtotalPence)} />
        {server.basket?.appliedPromotions
          .filter((offer) => offer.discountPence > 0)
          .map((offer) => (
            <Row
              key={offer.promotionId}
              label={offer.name}
              value={`−${formatPence(offer.discountPence)}`}
              good
            />
          ))}
        {fulfilment === 'delivery' ? (
          <Row
            label="Delivery"
            value={
              !zone
                ? 'Enter postcode'
                : totals.deliveryFeePence === 0 && zone.feePence > 0
                  ? 'Free'
                  : formatPence(totals.deliveryFeePence)
            }
          />
        ) : null}
        {totals.tipPence > 0 ? <Row label="Tip" value={formatPence(totals.tipPence)} /> : null}
        <AppText variant="muted">Includes VAT of {formatPence(totals.vatPence)}</AppText>
      </Card>

      <Card>
        <Heading>Promo code</Heading>
        {appliedCode ? (
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <AppText variant="strong">{appliedCode}</AppText>
            <Button
              label="Remove"
              variant="outline"
              onPress={() => {
                setAppliedCode('');
                setCodeDraft('');
              }}
            />
          </View>
        ) : (
          <>
            <Field
              label="Code"
              value={codeDraft}
              onChangeText={setCodeDraft}
              autoCapitalize="characters"
              maxLength={20}
            />
            <Button
              label="Apply"
              variant="outline"
              disabled={!codeDraft.trim()}
              onPress={() => setAppliedCode(codeDraft.trim().toUpperCase())}
            />
          </>
        )}
        {code ? (
          <AppText
            variant="small"
            style={{ color: code.status === 'applied' ? colors.green[500] : colors.red[700] }}
          >
            {code.message}
          </AppText>
        ) : null}
      </Card>

      {blockingProblem ? (
        <AppText variant="small" style={{ color: colors.red[700] }} accessibilityRole="alert">
          {blockingProblem.message}
        </AppText>
      ) : null}
    </Screen>
  );
}

function Row({ label, value, good }: { label: string; value: string; good?: boolean }) {
  const style = good ? { color: colors.green[500] } : undefined;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
      <AppText variant="small" style={[{ flex: 1 }, style]}>
        {label}
      </AppText>
      <AppText variant="small" style={style}>
        {value}
      </AppText>
    </View>
  );
}
