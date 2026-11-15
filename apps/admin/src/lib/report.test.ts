import { describe, expect, it } from 'vitest';
import { csvCell, quickRanges, salesCsv } from './report';

describe('quickRanges', () => {
  it('works out months, including across a year end', () => {
    const ranges = quickRanges('2027-01-05');
    expect(ranges.find((r) => r.label === 'Last month')).toEqual({
      label: 'Last month',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(ranges.find((r) => r.label === 'Last 7 days')).toMatchObject({ from: '2026-12-30' });
  });
});

describe('csv', () => {
  it('quotes and defuses spreadsheet formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
  });

  it('writes a row per day and a total in pounds', () => {
    const day = {
      orders: 2,
      refundedOrders: 0,
      grossPence: 3050,
      foodPence: 2800,
      discountPence: 0,
      deliveryPence: 250,
      tipPence: 0,
      vatPence: 508,
      refundedPence: 500,
      vatRefundedPence: 83,
    };
    const csv = salesCsv({
      from: '2026-11-14',
      to: '2026-11-14',
      days: [{ day: '2026-11-14', ...day }],
      totals: day,
      topItems: [],
      byKind: [],
      byHour: [],
      promotions: [],
    });
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('2026-11-14,2,0,30.50,28.00,0.00,2.50,0.00,5.08,5.00,0.83,25.50');
    expect(lines[2]!.startsWith('Total,')).toBe(true);
  });
});
