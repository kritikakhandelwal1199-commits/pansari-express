/**
 * Khata (udhaar) — customer credit kept by the shop, like the paper bahi-khata.
 *
 * One account per customer per business (vendor), keyed by the customer's mobile number so the
 * customer can also see their own balance after signing in. A counter bill paid "on khata" adds
 * the bill total to the balance (inside the same transaction as the sale); a payment taken later
 * (cash / UPI at the counter) reduces it. Every change is an append-only entry.
 *
 * All amounts are integer paise. Balance = amount the customer owes the shop.
 */
import type { Paise } from '../money.js';

export type KhataEntryKind = 'CREDIT_SALE' | 'PAYMENT' | 'OPENING';
export type KhataPaymentMethod = 'CASH' | 'UPI';

export interface KhataAccount {
  accountId: string;
  vendorId: string;
  name: string;
  /** E.164, e.g. +919876543210 */
  phone: string;
  /** 0 = no limit */
  creditLimit: Paise;
  balance: Paise;
  note: string | null;
  lastEntryMs: number | null;
  createdMs: number;
}

export interface KhataEntry {
  entryId: string;
  accountId: string;
  vendorId: string;
  phone: string;
  kind: KhataEntryKind;
  /** +ve = customer owes more, -ve = paid back */
  amount: Paise;
  balanceAfter: Paise;
  method: KhataPaymentMethod | null;
  invoiceNo: string | null;
  orderId?: string | null;
  note: string | null;
  byUid: string;
  atMs: number;
}

export class KhataError extends Error {
  constructor(
    public code: 'BAD_NAME' | 'BAD_PHONE' | 'BAD_LIMIT' | 'BAD_AMOUNT' | 'OVER_LIMIT' | 'OVERPAID' | 'WRONG_SHOP',
    message: string,
  ) {
    super(message);
    this.name = 'KhataError';
  }
}

/** Largest credit limit / opening balance accepted (₹5,00,000). */
export const KHATA_MAX: Paise = 50_000_000;

export function normalisePhone(raw: string): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
  if (!/^[6-9]\d{9}$/.test(ten)) throw new KhataError('BAD_PHONE', 'Enter a 10-digit Indian mobile number');
  return `+91${ten}`;
}

export function khataAccountId(vendorId: string, phone: string): string {
  return `${vendorId}_${normalisePhone(phone).slice(3)}`;
}

export function validateKhataAccount(input: { name: string; phone: string; creditLimit: number; note?: string | null }) {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60) throw new KhataError('BAD_NAME', 'Enter the customer name (2–60 letters)');
  const phone = normalisePhone(input.phone);
  const creditLimit = Number(input.creditLimit ?? 0);
  if (!Number.isSafeInteger(creditLimit) || creditLimit < 0 || creditLimit > KHATA_MAX) throw new KhataError('BAD_LIMIT', 'Credit limit must be between ₹0 (no limit) and ₹5,00,000');
  const note = input.note ? String(input.note).trim().slice(0, 120) || null : null;
  return { name, phone, creditLimit, note };
}

/** A counter bill put on khata. Throws if the new balance would cross the limit. */
export function planKhataCharge(acc: Pick<KhataAccount, 'balance' | 'creditLimit' | 'name' | 'vendorId'>, amount: Paise, vendorId: string) {
  if (acc.vendorId !== vendorId) throw new KhataError('WRONG_SHOP', 'This khata belongs to another shop');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new KhataError('BAD_AMOUNT', 'Bill amount must be more than zero');
  const balanceAfter = acc.balance + amount;
  if (acc.creditLimit > 0 && balanceAfter > acc.creditLimit) {
    throw new KhataError('OVER_LIMIT', `${acc.name}'s khata limit is ₹${(acc.creditLimit / 100).toFixed(2)} — ₹${(Math.max(0, acc.creditLimit - acc.balance) / 100).toFixed(2)} is left. Take part payment or raise the limit.`);
  }
  return { amount, balanceAfter };
}

/** Money received against the khata. Cannot be more than what is owed. */
export function planKhataPayment(acc: Pick<KhataAccount, 'balance'>, amount: Paise, method: string) {
  if (method !== 'CASH' && method !== 'UPI') throw new KhataError('BAD_AMOUNT', 'Payment must be cash or UPI');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new KhataError('BAD_AMOUNT', 'Enter the amount received');
  if (amount > acc.balance) throw new KhataError('OVERPAID', `Only ₹${(acc.balance / 100).toFixed(2)} is due`);
  return { amount: -amount, balanceAfter: acc.balance - amount, method: method as KhataPaymentMethod };
}

/** Days since the last entry, used to show "pending since" on the list. */
export function khataAge(acc: Pick<KhataAccount, 'balance' | 'lastEntryMs'>, nowMs: number): number | null {
  if (acc.balance <= 0 || !acc.lastEntryMs) return null;
  return Math.max(0, Math.floor((nowMs - acc.lastEntryMs) / 86_400_000));
}

/** Polite bilingual reminder for WhatsApp / SMS. */
export function khataReminderText(acc: Pick<KhataAccount, 'name' | 'balance'>, shopName: string): string {
  const amt = `₹${(acc.balance / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Namaste ${acc.name} ji, ${shopName} ke khate mein aapka ${amt} baaki hai. Suvidha anusaar jama kar dijiye. Dhanyavaad!\n\nHello ${acc.name}, ${amt} is due on your khata at ${shopName}. Please pay at your convenience. Thank you.`;
}

/** Opens WhatsApp with the message ready; the shop presses send. No WhatsApp account or API needed. */
export function whatsappLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

export function khataTotals(accounts: Pick<KhataAccount, 'balance'>[]) {
  const due = accounts.filter((a) => a.balance > 0);
  return { customers: accounts.length, withDue: due.length, totalDue: due.reduce((s, a) => s + a.balance, 0) };
}
