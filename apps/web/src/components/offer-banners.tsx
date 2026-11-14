import Link from 'next/link';
import { getOffers } from '@/lib/offers';

/** Banners for offers that are on right now and have a banner switched on. */
export async function OfferBanners() {
  const offers = (await getOffers()).filter((o) => o.liveNow && o.banner.show);
  if (offers.length === 0) return null;
  return (
    <section aria-label="Current offers" className="mx-auto max-w-5xl space-y-3 px-4 pt-6">
      {offers.slice(0, 3).map((offer) => (
        <Link
          key={offer.id}
          href="/offers"
          className="block rounded-xl bg-green-600 px-5 py-4 text-white shadow-card transition-colors duration-150 hover:bg-green-700"
        >
          <span className="font-display text-xl font-black">{offer.banner.headline}</span>
          {offer.banner.body && <span className="mt-1 block">{offer.banner.body}</span>}
        </Link>
      ))}
    </section>
  );
}
