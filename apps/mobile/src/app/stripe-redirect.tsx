import { router } from 'expo-router';
import { useEffect } from 'react';
import { Loading } from '@/components/ui';

/**
 * Where a bank's security check returns to (maidstonepizza://stripe-redirect).
 * The root layout hands the link to Stripe; this screen just steps back to the
 * payment that was in progress.
 */
export default function StripeRedirect() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  return <Loading label="Returning to your payment" />;
}
