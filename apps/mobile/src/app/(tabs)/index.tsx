import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { formatPence, lowestPrice } from '@mp/pricing';
import type { MenuItem } from '@mp/validation';
import { AppText, Loading, Problem } from '@/components/ui';
import { useMenu } from '@/lib/menu';
import { TOUCH, colors, radii, space } from '@/lib/theme';

function ItemRow({ item, tagNames }: { item: MenuItem; tagNames: Map<string, string> }) {
  const price = lowestPrice(item);
  const from = item.variants.length > 1 ? `from ${formatPence(price)}` : formatPence(price);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${from}${item.soldOut ? ', sold out' : ''}`}
      accessibilityHint="Opens choices for this item"
      onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      {item.imageUrl ? (
        <Image
          source={{ uri: item.imageUrl }}
          style={styles.photo}
          contentFit="cover"
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      ) : null}
      <View style={{ flex: 1, gap: space.xs }}>
        <AppText variant="strong">{item.name}</AppText>
        {item.description ? (
          <AppText variant="muted" numberOfLines={2}>
            {item.description}
          </AppText>
        ) : null}
        <AppText variant="small">
          {item.soldOut ? 'Sold out' : from}
          {item.tags.length ? `  ·  ${item.tags.map((t) => tagNames.get(t) ?? t).join(', ')}` : ''}
        </AppText>
      </View>
    </Pressable>
  );
}

export default function MenuScreen() {
  const { menu, loading, error, reload } = useMenu();
  const [category, setCategory] = useState<string | null>(null);

  const tagNames = useMemo(
    () => new Map((menu?.dietaryTags ?? []).map((t) => [t.code, t.name])),
    [menu],
  );
  const sections = useMemo(
    () =>
      (menu?.categories ?? [])
        .filter((c) => c.items.length > 0 && (category === null || c.id === category))
        .map((c) => ({ key: c.id, title: c.name, data: c.items })),
    [menu, category],
  );

  if (!menu && loading) return <Loading label="Loading the menu" />;
  if (!menu) return <Problem message={error ?? 'The menu is not available.'} onRetry={reload} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.cream[100] }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chips}
        contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}
        accessibilityRole="tablist"
      >
        {[{ id: null, name: 'Everything' }, ...menu.categories].map((c) => {
          const selected = c.id === category;
          return (
            <Pressable
              key={c.id ?? 'all'}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setCategory(c.id)}
              style={[styles.chip, selected && styles.chipOn]}
            >
              <AppText variant="strong" style={selected ? { color: colors.white } : undefined}>
                {c.name}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ItemRow item={item} tagNames={tagNames} />}
        renderSectionHeader={({ section }) => (
          <AppText variant="title" accessibilityRole="header" style={styles.section}>
            {section.title}
          </AppText>
        )}
        contentContainerStyle={{ padding: space.lg, gap: space.sm }}
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
        ListFooterComponent={
          <AppText variant="muted" style={{ marginTop: space.lg }}>
            Prices include VAT. Allergy questions: please contact the shop before ordering.
          </AppText>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexGrow: 0, paddingVertical: space.sm },
  chip: {
    minHeight: TOUCH - 8,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.ink[300],
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.red[500], borderColor: colors.red[500] },
  section: { marginTop: space.lg, marginBottom: space.xs },
  row: {
    minHeight: TOUCH,
    flexDirection: 'row',
    gap: space.md,
    padding: space.md,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.ink[300],
  },
  photo: { width: 84, height: 84, borderRadius: radii.md, backgroundColor: colors.cream[200] },
});
