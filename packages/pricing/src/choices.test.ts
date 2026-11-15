import { describe, expect, it } from 'vitest';
import { MAX_LINE_QUANTITY } from './basket';
import {
  addLine,
  initialSelection,
  parseStoredLines,
  setLineQuantity,
  toggleChoice,
  type ResolvedGroup,
  type StoredLine,
} from './choices';

const option = (id: string, soldOut = false) => ({
  id,
  name: id,
  pricePence: 100,
  prices: {},
  soldOut,
  allergens: [],
});

const group = (id: string, min: number, max: number | null, ids: string[]): ResolvedGroup =>
  ({
    group: { id, name: id, minSelect: min, maxSelect: max, options: ids.map((o) => option(o)) },
    minSelect: min,
    maxSelect: max,
    freeSelect: 0,
  }) as unknown as ResolvedGroup;

const line = (over: Partial<StoredLine> = {}) => ({
  itemId: 'pizza',
  variantId: 'large',
  quantity: 1,
  selections: [{ groupId: 'base', optionIds: ['thin'] }],
  notes: '',
  ...over,
});

describe('choosing options', () => {
  it('starts must-choose-one groups on the first available option', () => {
    const base = group('base', 1, 1, ['classic', 'thin']);
    base.group.options[0]!.soldOut = true;
    expect(initialSelection([base, group('toppings', 0, 2, ['ham'])])).toEqual({
      base: ['thin'],
      toppings: [],
    });
  });

  it('swaps a single choice, and stops at a group limit', () => {
    const base = group('base', 1, 1, ['classic', 'thin']);
    expect(toggleChoice({ base: ['classic'] }, base, 'thin')).toEqual({ base: ['thin'] });
    const toppings = group('toppings', 0, 2, ['a', 'b', 'c']);
    let chosen = toggleChoice({}, toppings, 'a');
    chosen = toggleChoice(chosen, toppings, 'b');
    expect(toggleChoice(chosen, toppings, 'c')).toBe(chosen);
    expect(toggleChoice(chosen, toppings, 'a')).toEqual({ toppings: ['b'] });
  });
});

describe('the basket', () => {
  it('merges the same choices, in any order, and caps the quantity', () => {
    let lines = addLine([], line({ quantity: 15 }), 'k1');
    lines = addLine(
      lines,
      line({
        quantity: 10,
        selections: [
          { groupId: 'base', optionIds: ['thin'] },
          { groupId: 'x', optionIds: [] },
        ],
      }),
      'k2',
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]!.quantity).toBe(MAX_LINE_QUANTITY);
  });

  it('keeps different notes as separate lines', () => {
    const lines = addLine(addLine([], line(), 'k1'), line({ notes: ' well done ' }), 'k2');
    expect(lines.map((l) => [l.key, l.notes])).toEqual([
      ['k1', ''],
      ['k2', 'well done'],
    ]);
  });

  it('removes a line set below one', () => {
    const lines = addLine([], line(), 'k1');
    expect(setLineQuantity(lines, 'k1', 3)[0]!.quantity).toBe(3);
    expect(setLineQuantity(lines, 'k1', 0)).toEqual([]);
  });

  it('drops anything malformed when reading a saved basket', () => {
    expect(parseStoredLines('not json')).toEqual([]);
    expect(parseStoredLines('{"a":1}')).toEqual([]);
    const saved = JSON.stringify([{ ...line(), key: 'k1', notes: undefined }, { key: 'x' }]);
    expect(parseStoredLines(saved)).toEqual([{ ...line(), key: 'k1', notes: '' }]);
  });
});
