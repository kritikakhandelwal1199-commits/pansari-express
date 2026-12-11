/**
 * RazorpayX — paying riders from the business current account (UPI or bank, IMPS / NEFT).
 * Contact → fund account → payout; idempotent with X-Payout-Idempotency. Status arrives by webhook
 * (payout.processed / payout.failed / payout.reversed). Docs: razorpay.com/docs/api/x/payouts
 * Needs a RazorpayX account (separate KYC) — off until PAYOUTS_MODE=razorpayx and the account number is set.
 */
import { basicAuth, callJson, type FetchLike } from './http.js';

export interface RazorpayXConfig {
  keyId: string;
  keySecret: string;
  /** The RazorpayX "customer identifier" account number (Dashboard → My Account & Settings → Banking). */
  accountNumber: string;
  fetch?: FetchLike;
  baseUrl?: string;
}

export type PayoutDestination = { kind: 'UPI'; vpa: string; name: string } | { kind: 'BANK'; ifsc: string; accountNumber: string; name: string };

export interface PayoutResult {
  id: string;
  status: 'queued' | 'pending' | 'processing' | 'processed' | 'reversed' | 'cancelled' | 'rejected' | 'failed';
  utr: string | null;
  mode: string;
  amount: number;
}

export function validVpa(v: string): boolean {
  return /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(v.trim());
}
export function validIfsc(v: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.trim().toUpperCase());
}

export class RazorpayXClient {
  readonly provider = 'razorpayx';
  private base: string;
  private f: FetchLike;
  constructor(private cfg: RazorpayXConfig) {
    if (!cfg.keyId || !cfg.keySecret) throw new Error('RazorpayX keys are missing');
    if (!/^\d{8,20}$/.test(cfg.accountNumber)) throw new Error('RazorpayX account number is missing');
    this.base = cfg.baseUrl ?? 'https://api.razorpay.com/v1';
    this.f = cfg.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }
  private auth(extra: Record<string, string> = {}) {
    return { authorization: basicAuth(this.cfg.keyId, this.cfg.keySecret), ...extra };
  }

  async payout(i: { amount: number; referenceId: string; to: PayoutDestination; contactRef: string; narration: string }): Promise<PayoutResult> {
    if (!Number.isSafeInteger(i.amount) || i.amount < 100) throw new Error('Payout must be at least ₹1');
    if (i.to.kind === 'UPI' && !validVpa(i.to.vpa)) throw new Error('Enter a valid UPI id');
    if (i.to.kind === 'BANK' && (!validIfsc(i.to.ifsc) || !/^\d{9,18}$/.test(i.to.accountNumber))) throw new Error('Enter a valid IFSC and account number');
    const contact = await callJson<{ id: string }>(this.provider, this.f, `${this.base}/contacts`, { headers: this.auth(), body: { name: i.to.name.slice(0, 50), type: 'employee', reference_id: i.contactRef.slice(0, 40) } });
    const fund = await callJson<{ id: string }>(this.provider, this.f, `${this.base}/fund_accounts`, {
      headers: this.auth(),
      body: i.to.kind === 'UPI' ? { contact_id: contact.id, account_type: 'vpa', vpa: { address: i.to.vpa.trim() } } : { contact_id: contact.id, account_type: 'bank_account', bank_account: { name: i.to.name.slice(0, 50), ifsc: i.to.ifsc.toUpperCase(), account_number: i.to.accountNumber } },
    });
    return callJson<PayoutResult>(this.provider, this.f, `${this.base}/payouts`, {
      headers: this.auth({ 'X-Payout-Idempotency': i.referenceId }),
      body: { account_number: this.cfg.accountNumber, fund_account_id: fund.id, amount: i.amount, currency: 'INR', mode: i.to.kind === 'UPI' ? 'UPI' : 'IMPS', purpose: 'payout', queue_if_low_balance: true, reference_id: i.referenceId.slice(0, 40), narration: i.narration.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 30) },
    });
  }
}
