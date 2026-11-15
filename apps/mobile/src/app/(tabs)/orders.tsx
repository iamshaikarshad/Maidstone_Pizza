import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { formatPence } from '@mp/pricing';
import { STATUS_LABEL, formatWhen } from '@mp/types';
import type { OrderSummary } from '@mp/validation';
import { AppText, Button, Card } from '@/components/ui';
import { api } from '@/lib/api';
import { loadSavedOrders, type SavedOrder } from '@/lib/saved-orders';
import { useSession } from '@/lib/session';
import { TOUCH, colors, space } from '@/lib/theme';

interface Row {
  id: string;
  number: number;
  placedAt: string;
  summary: OrderSummary | null;
}

/** Orders from the account (any device) and orders placed on this phone, newest first. */
function merge(account: OrderSummary[], saved: SavedOrder[]): Row[] {
  const rows = new Map<string, Row>();
  for (const o of saved)
    rows.set(o.id, { id: o.id, number: o.number, placedAt: o.placedAt, summary: null });
  for (const o of account)
    rows.set(o.id, { id: o.id, number: o.orderNumber, placedAt: o.createdAt, summary: o });
  return [...rows.values()].sort((a, b) => b.placedAt.localeCompare(a.placedAt));
}

export default function OrdersScreen() {
  const { session } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [saved, account] = await Promise.all([
      loadSavedOrders(),
      session ? api.myOrders().catch(() => []) : Promise.resolve([]),
    ]);
    setRows(merge(account, saved));
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const now = new Date();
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
      {rows && rows.length === 0 ? (
        <Card>
          <AppText>No orders yet.</AppText>
          {!session ? (
            <>
              <AppText variant="small">
                Ordered on another phone or the website? Sign in to see those orders here.
              </AppText>
              <Button label="Sign in" variant="outline" onPress={() => router.push('/sign-in')} />
            </>
          ) : null}
        </Card>
      ) : null}
      {(rows ?? []).map((row) => (
        <Pressable
          key={row.id}
          accessibilityRole="button"
          accessibilityLabel={`Order ${row.number}${row.summary ? `, ${STATUS_LABEL[row.summary.status]}` : ''}`}
          onPress={() => router.push({ pathname: '/order/[id]', params: { id: row.id } })}
          style={({ pressed }) => [{ minHeight: TOUCH }, pressed && { opacity: 0.85 }]}
        >
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="strong">Order #{row.number}</AppText>
              {row.summary ? (
                <AppText variant="strong">{formatPence(row.summary.totalPence)}</AppText>
              ) : null}
            </View>
            <AppText variant="muted">
              {formatWhen(row.placedAt, 'Europe/London', now)}
              {row.summary ? `  ·  ${STATUS_LABEL[row.summary.status]}` : ''}
            </AppText>
          </Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}
