/** A row of headline figures. Plain numbers: no colour carries meaning here. */
export function StatTiles({
  items,
  label,
}: {
  items: Array<{ label: string; value: string; note?: string }>;
  label: string;
}) {
  return (
    <dl aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-ink-900/10 bg-white p-4">
          <dt className="text-sm text-ink-500">{item.label}</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums">{item.value}</dd>
          {item.note && <dd className="mt-1 text-xs text-ink-500">{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
