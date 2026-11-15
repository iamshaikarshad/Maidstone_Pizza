import { Image } from 'expo-image';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  MAX_LINE_QUANTITY,
  checkSelection,
  formatPence,
  groupSelections,
  initialSelection,
  isSingleChoice,
  optionPrice,
  priceItem,
  resolveGroups,
  toggleChoice,
} from '@mp/pricing';
import type { Menu, MenuItem } from '@mp/validation';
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
  Stepper,
} from '@/components/ui';
import { useBasket } from '@/lib/basket';
import { useMenu } from '@/lib/menu';
import { colors, radii, space } from '@/lib/theme';

function findItem(menu: Menu, id: string): MenuItem | null {
  for (const category of menu.categories) {
    const item = category.items.find((i) => i.id === id);
    if (item) return item;
  }
  return null;
}

function Allergens({ item, menu }: { item: MenuItem; menu: Menu }) {
  const names = new Map(menu.allergens.map((a) => [a.code, a.name]));
  if (!item.allergensConfirmed) {
    return (
      <Card style={{ borderColor: colors.amber[500] }}>
        <AppText variant="strong">Allergen information</AppText>
        <AppText variant="small">
          We have not confirmed the allergens for this item yet. If you have an allergy, please
          contact the shop before ordering.
        </AppText>
      </Card>
    );
  }
  const contains = item.allergens
    .filter((a) => !a.mayContain)
    .map((a) => names.get(a.code) ?? a.code);
  const may = item.allergens.filter((a) => a.mayContain).map((a) => names.get(a.code) ?? a.code);
  return (
    <Card>
      <AppText variant="strong">Allergens</AppText>
      <AppText variant="small">
        {contains.length ? `Contains: ${contains.join(', ')}.` : 'No listed allergens.'}
        {may.length ? ` May contain: ${may.join(', ')}.` : ''}
      </AppText>
      <AppText variant="muted">Extra toppings and bases can add allergens.</AppText>
    </Card>
  );
}

function Configurator({ item, menu }: { item: MenuItem; menu: Menu }) {
  const basket = useBasket();
  const groups = useMemo(() => resolveGroups(item, menu), [item, menu]);
  const [variantSlug, setVariantSlug] = useState(item.variants[0]!.slug);
  const [selected, setSelected] = useState(() => initialSelection(groups));
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const variant = item.variants.find((v) => v.slug === variantSlug) ?? item.variants[0]!;

  const { price, problems } = useMemo(() => {
    const selections = groupSelections(groups, selected);
    return { price: priceItem(variant, selections), problems: checkSelection(selections) };
  }, [groups, selected, variant]);
  const canAdd = !item.soldOut && problems.length === 0;

  function add() {
    basket.add({
      itemId: item.id,
      variantId: variant.id,
      quantity,
      selections: groups.map((g) => ({
        groupId: g.group.id,
        optionIds: selected[g.group.id] ?? [],
      })),
      notes,
    });
    router.back();
  }

  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Stepper
            label="Quantity"
            value={quantity}
            max={MAX_LINE_QUANTITY}
            onChange={setQuantity}
          />
          <Button
            style={{ flex: 1 }}
            label={item.soldOut ? 'Sold out' : `Add · ${formatPence(price.totalPence * quantity)}`}
            accessibilityHint={problems.length ? 'Complete the choices above first' : undefined}
            disabled={!canAdd}
            onPress={add}
          />
        </View>
      }
    >
      <Stack.Screen options={{ title: item.name }} />
      {item.imageUrl ? (
        <Image
          source={{ uri: item.imageUrl }}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radii.lg }}
          contentFit="cover"
          accessible={false}
        />
      ) : null}
      <View style={{ gap: space.xs }}>
        <AppText variant="title" accessibilityRole="header">
          {item.name}
        </AppText>
        {item.description ? <AppText variant="small">{item.description}</AppText> : null}
      </View>

      <Allergens item={item} menu={menu} />

      {item.variants.length > 1 && (
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="Size">
          <Heading>Size</Heading>
          {item.variants.map((v) => (
            <ChoiceRow
              key={v.id}
              single
              label={v.name}
              detail={formatPence(v.pricePence)}
              selected={v.slug === variant.slug}
              onPress={() => setVariantSlug(v.slug)}
            />
          ))}
        </View>
      )}

      {groups.map((g) => {
        const chosen = selected[g.group.id] ?? [];
        const single = isSingleChoice(g);
        const atLimit = !single && g.maxSelect !== null && chosen.length >= g.maxSelect;
        return (
          <View
            key={g.group.id}
            style={{ gap: space.sm }}
            accessibilityRole={single ? 'radiogroup' : undefined}
            accessibilityLabel={g.group.name}
          >
            <Heading>{g.group.name}</Heading>
            {!single && (
              <AppText variant="muted">
                {g.maxSelect !== null ? `Choose up to ${g.maxSelect}. ` : ''}
                {g.freeSelect > 0 ? `${g.freeSelect} included. ` : ''}
                {chosen.length} chosen.
              </AppText>
            )}
            {g.group.options.map((option) => {
              const checked = chosen.includes(option.id);
              const cost = optionPrice(option, variant.slug);
              return (
                <ChoiceRow
                  key={option.id}
                  single={single}
                  label={option.soldOut ? `${option.name} (sold out)` : option.name}
                  detail={cost > 0 ? `+${formatPence(cost)}` : single ? 'No extra' : undefined}
                  selected={checked}
                  disabled={option.soldOut || (!checked && atLimit)}
                  onPress={() => setSelected((current) => toggleChoice(current, g, option.id))}
                />
              );
            })}
          </View>
        );
      })}

      <Field
        label="Special instructions (optional)"
        hint="For example “well done”. For allergies, please contact the shop instead."
        value={notes}
        maxLength={200}
        onChangeText={setNotes}
      />
    </Screen>
  );
}

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { menu, loading, error, reload } = useMenu();
  if (!menu && loading) return <Loading />;
  if (!menu) return <Problem message={error ?? 'The menu is not available.'} onRetry={reload} />;
  const item = findItem(menu, id);
  if (!item) return <Problem message="This item is no longer on the menu." />;
  return <Configurator item={item} menu={menu} />;
}
