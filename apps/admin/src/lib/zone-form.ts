import { parsePounds, penceToInput } from '@mp/pricing';
import { saveZoneSchema, type SaveZoneInput, type Zone } from '@mp/validation';

// The delivery area form as typed (text boxes), and turning it into a save.

export interface ZoneForm {
  name: string;
  /** Postcode areas as typed, for example "ME14, ME15 ME16". */
  prefixes: string;
  fee: string;
  minOrder: string;
  isActive: boolean;
  sortOrder: number;
}

export const blankZone = (): ZoneForm => ({
  name: '',
  prefixes: '',
  fee: '',
  minOrder: '',
  isActive: true,
  sortOrder: 0,
});

export const formFromZone = (zone: Zone): ZoneForm => ({
  name: zone.name,
  prefixes: zone.postcodePrefixes.join(', '),
  fee: penceToInput(zone.feePence),
  minOrder: penceToInput(zone.minOrderPence),
  isActive: zone.isActive,
  sortOrder: zone.sortOrder,
});

/** The save input, or the first problem in words. */
export function zoneFromForm(
  form: ZoneForm,
): { ok: true; value: SaveZoneInput } | { ok: false; error: string } {
  const fee = parsePounds(form.fee || '0');
  const minOrder = parsePounds(form.minOrder || '0');
  if (fee === null) return { ok: false, error: 'Enter the delivery fee in pounds, like 2.50.' };
  if (minOrder === null) return { ok: false, error: 'Enter the minimum order in pounds, like 12.' };
  const parsed = saveZoneSchema.safeParse({
    name: form.name,
    postcodePrefixes: form.prefixes
      .split(/[\s,]+/)
      .map((p) => p.trim())
      .filter(Boolean),
    feePence: fee,
    minOrderPence: minOrder,
    isActive: form.isActive,
    sortOrder: form.sortOrder,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'name') return { ok: false, error: 'Give the area a name.' };
    return { ok: false, error: issue?.message ?? 'Check the details.' };
  }
  return { ok: true, value: parsed.data };
}
