'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CheckoutRequest } from '@mp/api-client';
import type { PricedBasketResponse } from '@mp/validation';
import { browserApi } from '@/lib/api';

export interface PriceRequest {
  lines: CheckoutRequest['lines'];
  fulfilment: 'delivery' | 'collection';
  postcode?: string;
  tipPence: number;
  promoCode?: string;
}

/**
 * The server's price for the basket: the only one that includes offers that
 * depend on the customer, usage limits and promo codes. Asked again shortly
 * after anything changes; an answer to an older question is thrown away.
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
        const basket = await browserApi().priceBasket(request);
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
    /** The latest answer, even if it is for a slightly older basket. */
    basket: state.basket,
    /** True once the answer matches the basket as it is now. */
    upToDate: upToDate && !state.failed,
    failed: upToDate && state.failed,
  };
}
