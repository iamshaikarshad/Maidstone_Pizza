import Link from 'next/link';

const TABS = [
  { href: '/settings', label: 'General' },
  { href: '/settings/hours', label: 'Opening hours' },
  { href: '/settings/delivery', label: 'Delivery areas' },
];

export function SettingsNav({ current }: { current: string }) {
  return (
    <nav
      aria-label="Shop settings"
      className="mt-3 flex flex-wrap gap-1 border-b border-ink-900/10"
    >
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === current ? 'page' : undefined}
          className={
            'inline-flex min-h-11 items-center rounded-t-lg px-4 text-sm font-semibold ' +
            (tab.href === current ? 'border-b-2 border-red-500 text-red-700' : 'hover:bg-cream-200')
          }
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
