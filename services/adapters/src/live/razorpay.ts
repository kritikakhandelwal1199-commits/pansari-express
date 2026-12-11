/**
 * Razorpay — customer payments by Payment Link (UPI / cards / netbanking on Razorpay's hosted page, works the same
 * from the web shop and the phone app), webhook verification and refunds.
 * Docs: razorpay.com/docs/api/payments/payment-links  ·  …/webhooks/validate-test  ·  …/refunds
 * Keys come from Dashboard → Account & Settings → API keys (live after KYC). Nothing here runs until
 * PAYMENTS_MODE=razorpay and the keys are set.
 */
import { basicAuth, callJson, hmacSha256Hex, safeEqual, type FetchLike } from './http.js';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  fetch?: FetchLike;
  baseUrl?: string;
}

export interface PaymentLink {
  id: string;
  short_url: string;
  status: 'created' | 'partially_paid' | 'expired' | 'cancelled' | 'paid';
  amount: number;
  reference_id: string;
}

export interface RazorpayWebhook {
  event: string;
  /** Razorpay sends a unique id per delivery in the X-Razorpay-Event-Id header; we also key on payload ids. */
  payload: {
    payment_link?: { entity: { id: string; reference_id: string; status: string; amount_paid: number; notes?: Record<string, string> } };
    payment?: { entity: { id: string; amount: number; status: string; method: string; order_id?: string; notes?: Record<string, string>; error_description?: string } };
    refund?: { entity: { id: string; payment_id: string; amount: number; status: string; notes?: Record<string, string> } };
    payout?: { entity: { id: string; reference_id: string; status: string; amount: number; utr?: string | null; failure_reason?: string | null } };
  };
  created_at: number;
}

export class RazorpayClient {
  readonly provider = 'razorpay';
  private base: string;
  private f: FetchLike;
  constructor(private cfg: RazorpayConfig) {
    if (!cfg.keyId?.startsWith('rzp_')) throw new Error('Razorpay key id should start with rzp_');
    if (!cfg.keySecret) throw new Error('Razorpay key secret is missing');
    this.base = cfg.baseUrl ?? 'https://api.razorpay.com/v1';
    this.f = cfg.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }
  private auth() {
    return { authorization: basicAuth(this.cfg.keyId, this.cfg.keySecret) };
  }
  get isTestMode() {
    return this.cfg.keyId.startsWith('rzp_test_');
  }

  /** A payment link for one checkout session. Amount in paise; expires in 20 minutes by default. */
  createPaymentLink(i: { amount: number; referenceId: string; description: string; customer: { name?: string | null; contact?: string | null }; callbackUrl: string; expireBySec?: number; notes?: Record<string, string> }): Promise<PaymentLink> {
    if (!Number.isSafeInteger(i.amount) || i.amount < 100) throw new Error('Razorpay needs at least ₹1');
    return callJson<PaymentLink>(this.provider, this.f, `${this.base}/payment_links`, {
      headers: this.auth(),
      body: {
        amount: i.amount,
        currency: 'INR',
        accept_partial: false,
        reference_id: i.referenceId.slice(0, 40),
        description: i.description.slice(0, 2048),
        customer: { ...(i.customer.name ? { name: i.customer.name } : {}), ...(i.customer.contact ? { contact: i.customer.contact } : {}) },
        notify: { sms: false, email: false },
        reminder_enable: false,
        callback_url: i.callbackUrl,
        callback_method: 'get',
        expire_by: i.expireBySec ?? Math.floor(Date.now() / 1000) + 20 * 60,
        notes: i.notes ?? {},
      },
    });
  }

  fetchPaymentLink(id: string): Promise<PaymentLink & { payments?: { payment_id: string; amount: number; status: string }[] }> {
    return callJson(this.provider, this.f, `${this.base}/payment_links/${encodeURIComponent(id)}`, { headers: this.auth() });
  }

  /** Full or partial refund. Speed "normal" is free; "optimum" uses instant refunds where possible. */
  refund(paymentId: string, amount: number, notes: Record<string, string> = {}, speed: 'normal' | 'optimum' = 'normal'): Promise<{ id: string; status: string; amount: number }> {
    return callJson(this.provider, this.f, `${this.base}/payments/${encodeURIComponent(paymentId)}/refund`, { headers: this.auth(), body: { amount, speed, notes } });
  }

  /** X-Razorpay-Signature = HMAC-SHA256(raw request body, webhook secret), hex. */
  async verifyWebhook(rawBody: string, signature: string | undefined | null): Promise<boolean> {
    if (!signature || !this.cfg.webhookSecret) return false;
    return safeEqual(await hmacSha256Hex(this.cfg.webhookSecret, rawBody), signature);
  }

  /** Payment link callback (redirect): razorpay_signature = HMAC(link_id|reference_id|status|payment_id, key secret). */
  async verifyLinkCallback(q: { razorpay_payment_link_id: string; razorpay_payment_link_reference_id: string; razorpay_payment_link_status: string; razorpay_payment_id: string; razorpay_signature: string }): Promise<boolean> {
    const msg = `${q.razorpay_payment_link_id}|${q.razorpay_payment_link_reference_id}|${q.razorpay_payment_link_status}|${q.razorpay_payment_id}`;
    return safeEqual(await hmacSha256Hex(this.cfg.keySecret, msg), q.razorpay_signature ?? '');
  }
}
