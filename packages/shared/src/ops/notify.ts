/**
 * Notifications — what each event says, and who sees it.
 *
 * A notification is a short title + body + an in-app link. It lands in the bell inbox of every app and,
 * on phones with push allowed, as a push message. Audiences:
 *   USER    one person (the customer of an order, the rider it was given to)
 *   STORE   everyone who operates a store (owner, picker, cashier)
 *   ROLE    everyone with a role (compliance)
 *   VENDOR  every customer of the shop (festival offers)
 * Read state is kept on each device ("seen up to"), so the inbox needs no writes from the apps.
 *
 * Push text never carries the delivery code: it would show on a locked screen.
 */
import type { OrderStatus } from '../schema.js';
import type { Paise } from '../money.js';
import { BRAND } from '../brand.js';

export type NotifKind = 'ORDER' | 'OFFER' | 'RIDER' | 'STOCK' | 'SUPPORT' | 'KHATA' | 'KYC' | 'SYSTEM';
export type NotifAudience = 'USER' | 'STORE' | 'ROLE' | 'VENDOR';

export interface NotifMessage {
  kind: NotifKind;
  title: string;
  body: string;
  /** In-app path, e.g. /shop/orders/view?id=… */
  link: string | null;
}

export interface Notif extends NotifMessage {
  notifId: string;
  audience: NotifAudience;
  uid: string | null;
  vendorId: string | null;
  storeId: string | null;
  role: string | null;
  atMs: number;
}

const short = (orderId: string) => `#${orderId.slice(-6).toUpperCase()}`;
const rs = (p: Paise) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Message for the customer when their order moves; null for steps that don't need a ping. */
export function customerOrderNotif(status: OrderStatus, o: { orderId: string; storeName: string; refunded?: Paise; slotLabel?: string | null }): NotifMessage | null {
  const link = `/shop/orders/view?id=${o.orderId}`;
  const n = short(o.orderId);
  switch (status) {
    case 'ACCEPTED':
      return { kind: 'ORDER', title: 'Order accepted', body: o.slotLabel ? `${o.storeName} will deliver ${n} in your slot: ${o.slotLabel}.` : `${o.storeName} is packing ${n}.`, link };
    case 'PACKED':
      return { kind: 'ORDER', title: 'Packed and ready', body: `${n} is packed and waiting for the rider.`, link };
    case 'HANDED_TO_RIDER':
    case 'OUT_FOR_DELIVERY':
      return { kind: 'ORDER', title: 'On the way', body: `${n} is out for delivery. Keep your delivery code ready — it is on the order page.`, link };
    case 'DELIVERED':
      return { kind: 'ORDER', title: 'Delivered', body: `${n} was delivered. How was it? Tap to rate.`, link };
    case 'CANCELLED':
    case 'REJECTED':
      return { kind: 'ORDER', title: status === 'REJECTED' ? 'Order not accepted' : 'Order cancelled', body: o.refunded ? `${n}: ${rs(o.refunded)} is back in your ${BRAND.walletName}.` : `${n} was cancelled.`, link };
    default:
      return null;
  }
}

export function storeNewOrderNotif(o: { orderId: string; grandTotal: Paise; items: number; paymentLabel: string; slotLabel?: string | null }): NotifMessage {
  return { kind: 'ORDER', title: o.slotLabel ? 'New scheduled order' : 'New order', body: `${short(o.orderId)} · ${o.items} item${o.items === 1 ? '' : 's'} · ${rs(o.grandTotal)} · ${o.paymentLabel}${o.slotLabel ? ` · ${o.slotLabel}` : ''}`, link: `/staff/pick?id=${o.orderId}` };
}

export function storeCancelledNotif(orderId: string): NotifMessage {
  return { kind: 'ORDER', title: 'Order cancelled by customer', body: `${short(orderId)} was cancelled. Stock went back on the shelf.`, link: `/seller/orders` };
}

export function riderAssignedNotif(o: { orderId: string; storeName: string; cod: Paise }): NotifMessage {
  return { kind: 'RIDER', title: 'New delivery for you', body: `${short(o.orderId)} from ${o.storeName}${o.cod ? ` · collect ${rs(o.cod)} cash` : ''}.`, link: '/rider' };
}

export function ratingNotif(o: { orderId: string; stars: number; comment: string | null }): NotifMessage {
  return { kind: 'ORDER', title: `${o.stars}★ rating`, body: `${short(o.orderId)}${o.comment ? `: "${o.comment.slice(0, 80)}"` : ''}`, link: '/seller/orders' };
}

export function offerNotif(o: { title: string; subtitle: string | null; code?: string | null }): NotifMessage {
  return { kind: 'OFFER', title: o.title, body: [o.subtitle, o.code ? `Use code ${o.code}` : null].filter(Boolean).join(' · ') || 'New offer in the shop', link: '/shop' };
}

export function kycUploadedNotif(o: { ownerName: string | null; docLabel: string }): NotifMessage {
  return { kind: 'KYC', title: 'Document to check', body: `${o.ownerName ?? 'A rider'} uploaded ${o.docLabel}.`, link: '/compliance' };
}

export function ticketNotif(o: { ticketId: string; status: string; subject: string }): NotifMessage {
  return { kind: 'SUPPORT', title: o.status === 'RESOLVED' || o.status === 'CLOSED' ? 'Your request is resolved' : 'We are on it', body: o.subject.slice(0, 100), link: '/shop/account' };
}

/** Unread = newer than the device's "seen up to" mark. */
export function unreadCount(list: { atMs: number }[], seenUpToMs: number): number {
  return list.reduce((n, x) => n + (x.atMs > seenUpToMs ? 1 : 0), 0);
}

/** How long a notification stays in the inbox. */
export const NOTIF_KEEP_DAYS = 30;

/* Returns */
export function storeReturnNotif(o: { orderId: string; items: number; refund: Paise }): NotifMessage {
  return { kind: 'ORDER', title: 'Return request', body: `${short(o.orderId)}: ${o.items} item${o.items === 1 ? '' : 's'} reported, ${rs(o.refund)} to refund if you approve.`, link: '/seller/returns' };
}
export function customerReturnNotif(o: { orderId: string; approved: boolean; refund: Paise; note: string | null }): NotifMessage {
  return o.approved
    ? { kind: 'ORDER', title: 'Refund done', body: `${short(o.orderId)}: ${rs(o.refund)} is back in your ${BRAND.walletName}.`, link: `/shop/orders/view?id=${o.orderId}` }
    : { kind: 'ORDER', title: 'Return not accepted', body: `${short(o.orderId)}: ${o.note ?? 'The store could not accept this return.'}`, link: `/shop/orders/view?id=${o.orderId}` };
}
