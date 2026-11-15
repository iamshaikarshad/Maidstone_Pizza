import { formatPence } from '@mp/pricing';
import type { OrderView } from '@mp/validation';

// Short texts for app notifications. Lock screens show them to anyone nearby,
// so they carry the order number and status only: no address, phone or items.

export type PushStatus =
  'RECEIVED' | 'ACCEPTED' | 'READY' | 'OUT_FOR_DELIVERY' | 'REJECTED' | 'CANCELLED' | 'REFUNDED';

export function pushMessage(
  order: Pick<OrderView, 'orderNumber' | 'fulfilment'>,
  status: PushStatus,
  options: { refundPence?: number | null } = {},
): { title: string; body: string } {
  const number = `#${order.orderNumber}`;
  switch (status) {
    case 'RECEIVED':
      return {
        title: `Order ${number} received`,
        body: 'Thanks! We will let you know when the kitchen starts on it.',
      };
    case 'ACCEPTED':
      return {
        title: `We are making order ${number}`,
        body:
          order.fulfilment === 'delivery'
            ? 'Tap to see when it should arrive.'
            : 'Tap to see when it will be ready to collect.',
      };
    case 'READY':
      return { title: `Order ${number} is ready`, body: 'It is waiting for you at the shop.' };
    case 'OUT_FOR_DELIVERY':
      return { title: `Order ${number} is on its way`, body: 'It has left the shop.' };
    case 'REJECTED':
      return {
        title: `Sorry, we could not accept order ${number}`,
        body: 'Your payment is being refunded in full.',
      };
    case 'CANCELLED':
      return {
        title: `Order ${number} has been cancelled`,
        body: options.refundPence
          ? `We are refunding ${formatPence(options.refundPence)} to your card.`
          : 'Tap for details.',
      };
    case 'REFUNDED':
      return {
        title: `Refund for order ${number}`,
        body: `We have refunded ${formatPence(options.refundPence ?? 0)} to your card.`,
      };
  }
}
