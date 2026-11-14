import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, buttonClasses } from '@mp/ui';
import { getOffers, offerTerms } from '@/lib/offers';

export const metadata: Metadata = {
  title: 'Special offers',
  description: 'Current pizza deals and offers at Maidstone Pizza.',
};
export const dynamic = 'force-dynamic';

export default async function OffersPage() {
  const offers = await getOffers();
  const sorted = [...offers].sort((a, b) => Number(b.liveNow) - Number(a.liveNow));

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-4xl sm:text-5xl">Special offers</h1>
      <p className="mt-2 max-w-prose text-ink-700">
        Offers apply automatically in your basket when your order qualifies. Got a promo code? Enter
        it at checkout.
      </p>

      {sorted.length === 0 ? (
        <div className="mt-8 rounded-xl bg-white p-6 shadow-card ring-1 ring-ink-900/5">
          <p className="text-lg">There are no offers running right now. Check back soon.</p>
          <Link href="/menu" className={buttonClasses('primary') + ' mt-4'}>
            See the menu
          </Link>
        </div>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {sorted.map((offer) => {
            const terms = offerTerms(offer);
            return (
              <li
                key={offer.id}
                className="flex flex-col rounded-xl bg-white p-6 shadow-card ring-1 ring-ink-900/5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-2xl leading-tight">{offer.banner.headline || offer.name}</h2>
                  {offer.liveNow ? (
                    <Badge tone="green">On now</Badge>
                  ) : (
                    <Badge tone="neutral">Coming up</Badge>
                  )}
                </div>
                {(offer.description || offer.banner.body) && (
                  <p className="mt-2 text-ink-700">{offer.description || offer.banner.body}</p>
                )}
                {terms.length > 0 && (
                  <ul className="mt-3 space-y-1 text-sm text-ink-700">
                    {terms.map((term) => (
                      <li key={term}>{term}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto pt-4">
                  <Link href="/menu" className={buttonClasses('primary')}>
                    Order now
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
