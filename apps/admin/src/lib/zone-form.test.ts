import { describe, expect, it } from 'vitest';
import { blankZone, formFromZone, zoneFromForm } from './zone-form';

describe('zoneFromForm', () => {
  it('reads postcode areas typed with commas or spaces, in any case', () => {
    const result = zoneFromForm({
      ...blankZone(),
      name: 'Maidstone',
      prefixes: 'me14, ME15  me16',
      fee: '£2.50',
      minOrder: '12',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Maidstone',
        postcodePrefixes: ['ME14', 'ME15', 'ME16'],
        feePence: 250,
        minOrderPence: 1200,
        isActive: true,
        sortOrder: 0,
      },
    });
  });

  it('explains what is wrong', () => {
    expect(zoneFromForm({ ...blankZone(), name: 'X', prefixes: 'ME14 1AA' })).toMatchObject({
      ok: false,
    });
    expect(zoneFromForm({ ...blankZone(), name: 'X', prefixes: 'ME14', fee: 'two' })).toEqual({
      ok: false,
      error: 'Enter the delivery fee in pounds, like 2.50.',
    });
    expect(zoneFromForm({ ...blankZone(), prefixes: 'ME14' })).toEqual({
      ok: false,
      error: 'Give the area a name.',
    });
    expect(zoneFromForm({ ...blankZone(), name: 'X', prefixes: 'ME14, me14' })).toMatchObject({
      ok: false,
    });
  });

  it('round-trips a saved area', () => {
    const zone = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Town',
      postcodePrefixes: ['ME14'],
      feePence: 0,
      minOrderPence: 1500,
      isActive: false,
      sortOrder: 2,
    };
    const saved = { ...zone } as Partial<typeof zone>;
    delete saved.id;
    expect(zoneFromForm(formFromZone(zone))).toEqual({ ok: true, value: saved });
  });
});
