'use client';

import { useState, type FormEvent } from 'react';
import { formatPence } from '@mp/pricing';
import { Badge, Button } from '@mp/ui';
import type { Zone } from '@mp/validation';
import { ActionStatus, Check, Field, inputClass, smallButton, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';
import { blankZone, formFromZone, zoneFromForm, type ZoneForm } from '@/lib/zone-form';

function ZoneFields({
  id,
  form,
  onChange,
}: {
  id: string;
  form: ZoneForm;
  onChange: (form: ZoneForm) => void;
}) {
  const set = <K extends keyof ZoneForm>(key: K, value: ZoneForm[K]) =>
    onChange({ ...form, [key]: value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={`${id}-name`} title="Name">
        <input
          id={`${id}-name`}
          className={inputClass}
          maxLength={60}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
        />
      </Field>
      <Field
        id={`${id}-prefixes`}
        title="Postcode areas"
        help="The first half of the postcode, separated by commas: ME14, ME15"
      >
        <input
          id={`${id}-prefixes`}
          className={inputClass}
          value={form.prefixes}
          aria-describedby={`${id}-prefixes-help`}
          onChange={(e) => set('prefixes', e.target.value)}
        />
      </Field>
      <Field id={`${id}-fee`} title="Delivery fee (£)">
        <input
          id={`${id}-fee`}
          className={inputClass + ' max-w-32'}
          inputMode="decimal"
          value={form.fee}
          onChange={(e) => set('fee', e.target.value)}
        />
      </Field>
      <Field id={`${id}-min`} title="Minimum order (£)">
        <input
          id={`${id}-min`}
          className={inputClass + ' max-w-32'}
          inputMode="decimal"
          value={form.minOrder}
          onChange={(e) => set('minOrder', e.target.value)}
        />
      </Field>
      <Check checked={form.isActive} onChange={(v) => set('isActive', v)}>
        Delivering to this area
      </Check>
    </div>
  );
}

function ZoneCard({ zone }: { zone: Zone }) {
  const api = browserApi();
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [form, setForm] = useState(() => formFromZone(zone));

  async function save(event: FormEvent) {
    event.preventDefault();
    const result = zoneFromForm(form);
    if (!result.ok) {
      action.setError(result.error);
      return;
    }
    if (await action.run(() => api.admin.updateZone(zone.id, result.value), 'Saved.')) {
      setEditing(false);
    }
  }

  return (
    <li className="rounded-xl border border-ink-900/10 p-4">
      {editing ? (
        <form onSubmit={save} className="space-y-3">
          <ZoneFields id={`zone-${zone.id}`} form={form} onChange={setForm} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={action.busy}>
              Save
            </Button>
            <button
              type="button"
              className={smallButton}
              onClick={() => {
                setForm(formFromZone(zone));
                setEditing(false);
              }}
            >
              Back
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {zone.name}
              <Badge tone={zone.isActive ? 'green' : 'neutral'}>
                {zone.isActive ? 'Delivering' : 'Not delivering'}
              </Badge>
            </p>
            <p className="text-sm">{zone.postcodePrefixes.join(', ')}</p>
            <p className="text-sm text-ink-500">
              Fee {formatPence(zone.feePence)} · minimum order {formatPence(zone.minOrderPence)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallButton} onClick={() => setEditing(true)}>
              Edit<span className="sr-only"> {zone.name}</span>
            </button>
            {confirming ? (
              <>
                <button
                  type="button"
                  className={smallButton + ' bg-red-50 text-red-700'}
                  disabled={action.busy}
                  onClick={() => action.run(() => api.admin.deleteZone(zone.id))}
                >
                  Yes, remove {zone.name}
                </button>
                <button type="button" className={smallButton} onClick={() => setConfirming(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" className={smallButton} onClick={() => setConfirming(true)}>
                Remove<span className="sr-only"> {zone.name}</span>
              </button>
            )}
          </div>
        </div>
      )}
      <div className="mt-2">
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </li>
  );
}

export function ZonesEditor({ zones }: { zones: Zone[] }) {
  const api = browserApi();
  const action = useAction();
  const [form, setForm] = useState(blankZone);

  async function add(event: FormEvent) {
    event.preventDefault();
    const result = zoneFromForm({ ...form, sortOrder: zones.length });
    if (!result.ok) {
      action.setError(result.error);
      return;
    }
    if (await action.run(() => api.admin.createZone(result.value), 'Delivery area added.')) {
      setForm(blankZone());
    }
  }

  return (
    <div className="mt-6 max-w-3xl">
      <p className="text-sm text-ink-500">
        Customers can choose delivery only if their postcode starts with one of these areas. If an
        area is listed twice, the first one (top of the list) is used.
      </p>
      {zones.length === 0 ? (
        <p className="mt-4 font-semibold text-red-700">
          No delivery areas: customers can only collect.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {zones.map((zone) => (
            <ZoneCard key={zone.id} zone={zone} />
          ))}
        </ul>
      )}

      <form
        onSubmit={add}
        className="mt-8 space-y-3 rounded-xl border border-dashed border-ink-900/20 p-4"
      >
        <h2 className="text-lg">Add a delivery area</h2>
        <ZoneFields id="new-zone" form={form} onChange={setForm} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={action.busy}>
            Add area
          </Button>
          <ActionStatus error={action.error} message={action.message} />
        </div>
      </form>
    </div>
  );
}
