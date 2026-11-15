import { useEffect, useMemo, useState } from 'react';
import type { CheckoutRequest } from '@mp/api-client';
import type { PricedBasketResponse } from '@mp/validation';
import { api } from './api';

export interface PriceRequest {
  lines: CheckoutRequest['lines'];
  fulfilment: 'delivery' | 'collection';
  postcode?: string;
  tipPence: number;
  promoCode?: string;
}

/**
 * The server's price for the basket, the one that is charged: only it knows
 * about offers that depend on the customer, usage limits and promo codes.
 * Asked again shortly after anything changes; older answers are thrown away.
 * Same behaviour as the website's hook.
 */
export function useServerPrice(request: PriceRequest | null, refreshKey = 0) {
  const key = useMemo(() => (request ? JSON.stringify(request) : null), [request]);
  const [state, setState] = useState<{
    key: string | null;
    basket: PricedBasketResponse | null;
    failed: boolean;
  }>({ key: null, basket: null, failed: false });

  useEffect(() => {
    if (!key || !request) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const basket = await api.priceBasket({ ...request, channel: 'app' });
        if (current) setState({ key, basket, failed: false });
      } catch {
        if (current) setState((s) => ({ ...s, key, failed: true }));
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `request` is captured through `key`, which changes whenever it does.
  }, [key, refreshKey]);

  const upToDate = state.key === key && key !== null;
  return {
    basket: state.basket,
    upToDate: upToDate && !state.failed,
    failed: upToDate && state.failed,
  };
}
