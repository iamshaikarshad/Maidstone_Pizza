import { penceToInput } from '@mp/pricing';
import type { SalesReport } from '@mp/validation';
import { addDays } from './format';

// Report helpers: date ranges and the CSV download.

/** Quick ranges relative to today (shop time). */
export function quickRanges(today: string): Array<{ label: string; from: string; to: string }> {
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const lastMonthStart = `${lastMonthEnd.slice(0, 8)}01`;
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { label: 'Last 7 days', from: addDays(today, -6), to: today },
    { label: 'This month', from: monthStart, to: today },
    { label: 'Last month', from: lastMonthStart, to: lastMonthEnd },
  ];
}

const money = (pence: number) => (pence < 0 ? '-' : '') + penceToInput(Math.abs(pence));

/** Quotes a CSV cell, and stops spreadsheet apps treating it as a formula. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && typeof value === 'string') text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One row per day, plus a total row, in pounds. */
export function salesCsv(report: SalesReport): string {
  const header = [
    'Date',
    'Orders',
    'Fully refunded orders',
    'Takings (£)',
    'Food (£)',
    'Discounts (£)',
    'Delivery fees (£)',
    'Tips (£)',
    'VAT (£)',
    'Refunded (£)',
    'VAT on refunds, estimated (£)',
    'Net takings (£)',
  ];
  const row = (label: string, d: Omit<SalesReport['days'][number], 'day'>) => [
    label,
    d.orders,
    d.refundedOrders,
    money(d.grossPence),
    money(d.foodPence),
    money(d.discountPence),
    money(d.deliveryPence),
    money(d.tipPence),
    money(d.vatPence),
    money(d.refundedPence),
    money(d.vatRefundedPence),
    money(d.grossPence - d.refundedPence),
  ];
  const lines = [header, ...report.days.map((d) => row(d.day, d)), row('Total', report.totals)];
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
