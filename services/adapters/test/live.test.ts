import { describe, expect, it } from 'vitest';
import { GspIrnClient, hmacSha256Hex, RazorpayClient, RazorpayXClient, WhatsAppClient, type FetchLike } from '../src/index.js';

function recorder(responses: unknown[]) {
  const calls: { url: string; method?: string; headers?: Record<string, string>; body?: unknown }[] = [];
  const f: FetchLike = async (url, init) => {
    calls.push({ url, method: init?.method, headers: init?.headers, body: init?.body ? JSON.parse(init.body) : undefined });
    const r = responses.shift();
    const status = (r as { __status?: number })?.__status ?? 200;
    return { ok: status < 400, status, text: async () => JSON.stringify(r) };
  };
  return { calls, f };
}

describe('live providers (switched off by default)', () => {
  it('Razorpay: payment link request, webhook + callback signatures, refund', async () => {
    const { calls, f } = recorder([{ id: 'plink_1', short_url: 'https://rzp.io/i/abc', status: 'created', amount: 54_900, reference_id: 'ps_1' }, { id: 'rfnd_1', status: 'processed', amount: 100 }]);
    const rz = new RazorpayClient({ keyId: 'rzp_test_abc', keySecret: 'sec', webhookSecret: 'whsec', fetch: f });
    const link = await rz.createPaymentLink({ amount: 54_900, referenceId: 'ps_1', description: 'Order', customer: { name: 'Priya', contact: '+919999999994' }, callbackUrl: 'https://x.web.app/shop/pay' });
    expect(link.short_url).toMatch(/rzp\.io/);
    expect(calls[0]!.url).toBe('https://api.razorpay.com/v1/payment_links');
    expect(calls[0]!.headers!.authorization).toBe(`Basic ${btoa('rzp_test_abc:sec')}`);
    expect((calls[0]!.body as { amount: number; currency: string }).currency).toBe('INR');
    const raw = '{"event":"payment_link.paid"}';
    expect(await rz.verifyWebhook(raw, await hmacSha256Hex('whsec', raw))).toBe(true);
    expect(await rz.verifyWebhook(raw, 'bad')).toBe(false);
    const q = { razorpay_payment_link_id: 'plink_1', razorpay_payment_link_reference_id: 'ps_1', razorpay_payment_link_status: 'paid', razorpay_payment_id: 'pay_1', razorpay_signature: '' };
    q.razorpay_signature = await hmacSha256Hex('sec', 'plink_1|ps_1|paid|pay_1');
    expect(await rz.verifyLinkCallback(q)).toBe(true);
    await rz.refund('pay_1', 100);
    expect(calls[1]!.url).toBe('https://api.razorpay.com/v1/payments/pay_1/refund');
    expect(() => new RazorpayClient({ keyId: 'abc', keySecret: 's', webhookSecret: 'w' })).toThrow(/rzp_/);
  });
  it('RazorpayX: contact → fund account → idempotent payout', async () => {
    const { calls, f } = recorder([{ id: 'cont_1' }, { id: 'fa_1' }, { id: 'pout_1', status: 'processing', utr: null, mode: 'UPI', amount: 50_000 }]);
    const x = new RazorpayXClient({ keyId: 'rzp_live_x', keySecret: 's', accountNumber: '2323230012345678', fetch: f });
    const p = await x.payout({ amount: 50_000, referenceId: 'payout_abc', to: { kind: 'UPI', vpa: 'vikram@okaxis', name: 'Vikram Singh' }, contactRef: 'rider_v', narration: 'Rider earnings Dec' });
    expect(p.status).toBe('processing');
    expect(calls.map((c) => c.url.split('/v1/')[1])).toEqual(['contacts', 'fund_accounts', 'payouts']);
    expect(calls[2]!.headers!['X-Payout-Idempotency']).toBe('payout_abc');
    await expect(x.payout({ amount: 50_000, referenceId: 'r', to: { kind: 'UPI', vpa: 'not a vpa', name: 'V' }, contactRef: 'c', narration: 'n' })).rejects.toThrow(/UPI id/);
  });
  it('WhatsApp: template message to an Indian number', async () => {
    const { calls, f } = recorder([{ messages: [{ id: 'wamid.1' }] }]);
    const wa = new WhatsAppClient({ token: 'EAAG', phoneNumberId: '1234567890', fetch: f });
    await wa.sendTemplate('9999999994', 'order_update', ['On the way', 'Order #AB12CD is out for delivery']);
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect((calls[0]!.body as { to: string }).to).toBe('919999999994');
    expect(() => wa.sendTemplate('12345', 'order_update', [])).toThrow(/Indian mobile/);
  });
  it('GSP: auth token then INV-01 registration', async () => {
    const { calls, f } = recorder([{ Data: { AuthToken: 'tok' } }, { Status: 1, Data: { Irn: 'a'.repeat(64), AckNo: 1122, AckDt: '2026-12-11 10:00:00', SignedInvoice: 'jws', SignedQRCode: 'qr' } }]);
    const g = new GspIrnClient({ baseUrl: 'https://gsp.example/einvoice/v1', clientId: 'c', clientSecret: 's', gstin: '08ABCDE1234F1Z5', username: 'u', password: 'p', fetch: f });
    const r = await g.register({ Version: '1.1' } as never);
    expect(r.Irn).toHaveLength(64);
    expect(r.isMock).toBe(false);
    expect(calls[1]!.headers!['auth-token']).toBe('tok');
  });
});
