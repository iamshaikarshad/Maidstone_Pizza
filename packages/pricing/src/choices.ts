import type { Menu, MenuItem, MenuOptionGroup } from '@mp/validation';
import { MAX_BASKET_LINES, MAX_LINE_QUANTITY, type BasketLineInput } from './basket';
import type { GroupSelection } from './item';

// Choosing an item and keeping a basket, shared by the website and the app so
// both behave the same. Pure: storage and ids are the caller's job. The basket
// holds choices only, never prices.

/** A basket line as stored on the device. */
export interface StoredLine extends BasketLineInput {
  /** Stable id for this line in the list. */
  key: string;
  notes: string;
}

/** The lowest price an item can be bought for (its cheapest size). */
export function lowestPrice(item: MenuItem): number {
  return Math.min(...item.variants.map((v) => v.pricePence));
}

export interface ResolvedGroup {
  group: MenuOptionGroup;
  minSelect: number;
  maxSelect: number | null;
  freeSelect: number;
}

/** The option groups that apply to an item, with the item's own limits applied. */
export function resolveGroups(item: MenuItem, menu: Menu): ResolvedGroup[] {
  return item.optionGroups.flatMap((ref) => {
    const group = menu.optionGroups.find((g) => g.id === ref.groupId);
    if (!group || group.options.length === 0) return [];
    return [
      {
        group,
        minSelect: group.minSelect,
        maxSelect: ref.maxSelect ?? group.maxSelect,
        freeSelect: ref.freeSelect,
      },
    ];
  });
}

/** Exactly one must be chosen, like a base. */
export const isSingleChoice = (g: ResolvedGroup) => g.minSelect === 1 && g.maxSelect === 1;

/** Starting choices: the first available option in each must-choose-one group. */
export function initialSelection(groups: ResolvedGroup[]): Record<string, string[]> {
  return Object.fromEntries(
    groups.map((g) => {
      const first = g.group.options.find((o) => !o.soldOut);
      return [g.group.id, isSingleChoice(g) && first ? [first.id] : []];
    }),
  );
}

/** Choices after tapping an option. Ignores taps beyond a group's limit. */
export function toggleChoice(
  current: Record<string, string[]>,
  group: ResolvedGroup,
  optionId: string,
): Record<string, string[]> {
  const chosen = current[group.group.id] ?? [];
  if (isSingleChoice(group)) return { ...current, [group.group.id]: [optionId] };
  if (chosen.includes(optionId)) {
    return { ...current, [group.group.id]: chosen.filter((id) => id !== optionId) };
  }
  if (group.maxSelect !== null && chosen.length >= group.maxSelect) return current;
  return { ...current, [group.group.id]: [...chosen, optionId] };
}

/** The choices in the form priceItem and checkSelection take. */
export function groupSelections(
  groups: ResolvedGroup[],
  selected: Record<string, string[]>,
): GroupSelection[] {
  return groups.map((g) => ({
    groupId: g.group.id,
    minSelect: g.minSelect,
    maxSelect: g.maxSelect,
    freeSelect: g.freeSelect,
    selected: g.group.options.filter((o) => (selected[g.group.id] ?? []).includes(o.id)),
  }));
}

/** True when two lines are the same item with the same choices and note. */
export function sameChoices(a: BasketLineInput, b: BasketLineInput): boolean {
  const flat = (line: BasketLineInput) =>
    JSON.stringify([
      line.itemId,
      line.variantId,
      (line.notes ?? '').trim(),
      [...line.selections]
        .filter((s) => s.optionIds.length > 0)
        .sort((x, y) => x.groupId.localeCompare(y.groupId))
        .map((s) => [s.groupId, [...s.optionIds].sort()]),
    ]);
  return flat(a) === flat(b);
}

/** Adds a line, merging it into an identical one. `key` names a new line. */
export function addLine(current: StoredLine[], line: BasketLineInput, key: string): StoredLine[] {
  const existing = current.find((l) => sameChoices(l, line));
  if (existing) {
    return current.map((l) =>
      l === existing
        ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + line.quantity) }
        : l,
    );
  }
  if (current.length >= MAX_BASKET_LINES) return current;
  return [...current, { ...line, notes: (line.notes ?? '').trim(), key }];
}

/** Changes a line's quantity; below one removes it. */
export function setLineQuantity(
  current: StoredLine[],
  key: string,
  quantity: number,
): StoredLine[] {
  return quantity < 1
    ? current.filter((l) => l.key !== key)
    : current.map((l) =>
        l.key === key ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, quantity) } : l,
      );
}

/** Reads a saved basket, dropping anything malformed (the server validates every line anyway). */
export function parseStoredLines(raw: string | null): StoredLine[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (l): l is StoredLine =>
          typeof l === 'object' &&
          l !== null &&
          typeof l.key === 'string' &&
          typeof l.itemId === 'string' &&
          typeof l.variantId === 'string' &&
          Number.isInteger(l.quantity) &&
          Array.isArray(l.selections),
      )
      .map((l) => ({ ...l, notes: typeof l.notes === 'string' ? l.notes : '' }));
  } catch {
    return [];
  }
}
