import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { MAX_LINE_QUANTITY, formatPence, priceBasket } from '@mp/pricing';
import { AppText, Button, Card, Loading, Problem, Screen, Stepper } from '@/components/ui';
import { useBasket } from '@/lib/basket';
import { useMenu } from '@/lib/menu';
import { colors, space } from '@/lib/theme';

export default function BasketScreen() {
  const basket = useBasket();
  const { menu, loading, error, reload } = useMenu();

  // A preview from the menu on this phone. Offers, delivery and the final total
  // are worked out by the server at checkout.
  const priced = useMemo(
    () =>
      menu ? priceBasket(basket.lines, menu, { fulfilment: 'collection', tipPence: 0 }) : null,
    [basket.lines, menu],
  );

  if (!basket.ready || (!menu && loading)) return <Loading label="Loading your basket" />;
  if (!menu || !priced)
    return <Problem message={error ?? 'The menu is not available.'} onRetry={reload} />;

  if (basket.lines.length === 0) {
    return (
      <Screen>
        <AppText variant="title" accessibilityRole="header">
          Your basket is empty
        </AppText>
        <AppText variant="small">Add something from the menu to get started.</AppText>
        <Button label="See the menu" onPress={() => router.navigate('/')} />
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <AppText variant="strong">Items</AppText>
            <AppText variant="strong">{formatPence(priced.subtotalPence)}</AppText>
          </View>
          <AppText variant="muted">Offers and delivery are added at checkout.</AppText>
          <Button
            label="Go to checkout"
            disabled={priced.problems.length > 0}
            accessibilityHint={
              priced.problems.length ? 'Fix the items marked above first' : undefined
            }
            onPress={() => router.push('/checkout')}
          />
        </>
      }
    >
      {basket.lines.map((line, index) => {
        const p = priced.lines.find((l) => l.lineIndex === index);
        const problem = priced.problems.find((x) => x.lineIndex === index);
        return (
          <Card key={line.key}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
              <View style={{ flex: 1, gap: space.xs }}>
                <AppText variant="strong">
                  {p ? `${p.name} (${p.variantName})` : 'Item no longer available'}
                </AppText>
                {p && p.options.length > 0 ? (
                  <AppText variant="muted">{p.options.map((o) => o.name).join(', ')}</AppText>
                ) : null}
                {line.notes ? <AppText variant="muted">Note: {line.notes}</AppText> : null}
              </View>
              {p ? <AppText variant="strong">{formatPence(p.lineTotalPence)}</AppText> : null}
            </View>
            {problem ? (
              <AppText variant="small" style={{ color: colors.red[700] }} accessibilityRole="alert">
                {problem.message}
              </AppText>
            ) : null}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Stepper
                label={`Quantity of ${p?.name ?? 'item'}`}
                value={line.quantity}
                min={0}
                max={MAX_LINE_QUANTITY}
                onChange={(q) => basket.setQuantity(line.key, q)}
              />
              <Button
                label="Remove"
                variant="outline"
                onPress={() => basket.setQuantity(line.key, 0)}
              />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
