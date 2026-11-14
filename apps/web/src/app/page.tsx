import Image from 'next/image';
import Link from 'next/link';
import { Sunburst, buttonClasses } from '@mp/ui';
import { OfferBanners } from '@/components/offer-banners';

// Landing page. Popular items, a postcode check and opening hours are still to come.
// Rendered per request so offer banners switch on and off on time.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  return (
    <>
      <OfferBanners />
      <section className="relative overflow-hidden">
        <Sunburst
          rays={17}
          className="pointer-events-none absolute -top-10 left-1/2 w-[140vmax] max-w-none -translate-x-1/2 rotate-180 text-red-500/[0.07]"
        />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center px-4 pb-16 pt-12 text-center sm:pt-20">
          <Image
            src="/brand/logo.png"
            alt="Maidstone Pizza logo"
            width={280}
            height={280}
            priority
            className="h-52 w-52 animate-pop rounded-full shadow-raised sm:h-72 sm:w-72"
          />
          <h1 className="mt-8 text-4xl leading-tight sm:text-6xl">
            Proper pizza, <span className="text-red-500">made fresh</span> in Maidstone
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-700">
            Hand-stretched dough, generous toppings, delivered hot or ready to collect. Online
            ordering opens soon.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/menu" className={buttonClasses('primary', 'lg')}>
              See the menu
            </Link>
            <Link href="/offers" className={buttonClasses('outline', 'lg')}>
              Special offers
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
