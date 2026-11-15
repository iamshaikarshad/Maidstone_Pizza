import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import type { Promotion } from '@mp/validation';
import { AppText, Card, Loading, Problem } from '@/components/ui';
import { api } from '@/lib/api';
import { colors, space } from '@/lib/theme';

type Offer = Promotion & { liveNow: boolean };

/** Offers that apply automatically. Code-only offers are never listed. */
export default function OffersScreen() {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setOffers(await api.promotions());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!offers && failed) return <Problem message="Offers could not be loaded." onRetry={load} />;
  if (!offers) return <Loading label="Loading offers" />;

  return (
    <ScrollView
      style={{ backgroundColor: colors.cream[100] }}
      contentContainerStyle={{ padding: space.lg, gap: space.md }}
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
      {offers.length === 0 ? (
        <AppText>There are no special offers at the moment. Check back soon.</AppText>
      ) : (
        offers.map((offer) => (
          <Card key={offer.id}>
            <AppText variant="heading" accessibilityRole="header">
              {offer.name}
            </AppText>
            {offer.description ? <AppText variant="small">{offer.description}</AppText> : null}
            <AppText variant="muted">
              {offer.liveNow
                ? 'On now. Applied automatically in your basket at checkout.'
                : 'Not on right now: it applies at certain times.'}
            </AppText>
          </Card>
        ))
      )}
    </ScrollView>
  );
}
