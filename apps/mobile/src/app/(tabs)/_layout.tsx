import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useBasket } from '@/lib/basket';
import { colors, font } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const icon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    <Ionicons name={name} color={typeof color === 'string' ? color : undefined} size={size} />
  );

export default function TabsLayout() {
  const { itemCount } = useBasket();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.cream[100] },
        headerTitleStyle: { fontFamily: font.bodyBold, color: colors.ink[900] },
        tabBarActiveTintColor: colors.red[500],
        tabBarInactiveTintColor: colors.ink[500],
        tabBarStyle: { backgroundColor: colors.cream[50] },
        tabBarLabelStyle: { fontFamily: font.bodySemiBold },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Menu', tabBarIcon: icon('pizza-outline') }} />
      <Tabs.Screen
        name="offers"
        options={{ title: 'Offers', tabBarIcon: icon('pricetag-outline') }}
      />
      <Tabs.Screen
        name="basket"
        options={{
          title: 'Basket',
          tabBarIcon: icon('bag-handle-outline'),
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
          tabBarAccessibilityLabel:
            itemCount > 0 ? `Basket, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}` : 'Basket',
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{ title: 'Orders', tabBarIcon: icon('receipt-outline') }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'Account', tabBarIcon: icon('person-outline') }}
      />
    </Tabs>
  );
}
