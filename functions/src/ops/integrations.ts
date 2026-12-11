/**
 * Stage 7 — outside services, built and switched OFF until the business has the accounts and keys.
 * Turn one on by setting its mode in ~/.pansari-<project>.env (Cloud Shell) and its secrets with
 * `firebase functions:secrets:set …`, then redeploy functions. Details: docs/INTEGRATIONS.md.
 *
 *   PAYMENTS_MODE=razorpay   startOnlinePayment → Razorpay Payment Link → razorpayWebhook places the order (paid);
 *                            if the order can't be placed (stock gone, price changed) the payment is refunded.
 *   PAYOUTS_MODE=razorpayx   payRider "send by RazorpayX" → onPayoutCreated sends UPI / IMPS; webhook settles it;
 *                            a failed / reversed payout puts the money back into the rider's unpaid earnings.
 *   WHATSAPP_MODE=cloud      onNotifyWhatsApp: order updates to customers as approved templates; sendKhataReminder.
 *   IRN_MODE=gsp             onInvoiceIrn: B2B invoices get a real IRN + signed QR from your GSP, PDFs re-made.
 *   integrationStatus        owner / admin: which are on, which keys are missing (never the values).
 */
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { GspIrnClient, MockGstProvider, RazorpayClient, RazorpayXClient, WA_TEMPLATES, WhatsAppClient, type RazorpayWebhook } from '@pansari/adapters';
import { BRAND, COL, khataReminderText, randomId, type InvoiceComputation, type PaymentMethod } from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { caller, id, type Caller } from '../lib/model.js';
import { placeOrderFor, type OrderReq } from '../orders/onlineOrders.js';
import { finaliseInvoice } from '../sales/commitSale.js';

/* ---------------- modes + keys ---------------- */
const PAYMENTS_MODE = defineString('PAYMENTS_MODE', { default: 'mock' });
const PAYOUTS_MODE = defineString('PAYOUTS_MODE', { default: 'off' });
const WHATSAPP_MODE = defineString('WHATSAPP_MODE', { default: 'off' });
const IRN_MODE = defineString('IRN_MODE', { default: 'mock' });
const PUBLIC_WEB_URL = defineString('PUBLIC_WEB_URL', { default: '' });
const RAZORPAY_KEY_ID = defineString('RAZORPAY_KEY_ID', { default: '' });
const RAZORPAYX_ACCOUNT = defineString('RAZORPAYX_ACCOUNT', { default: '' });
const WHATSAPP_PHONE_ID = defineString('WHATSAPP_PHONE_ID', { default: '' });
const WHATSAPP_LANG = defineString('WHATSAPP_LANG', { default: 'en' });
const GSP_BASE_URL = defineString('GSP_BASE_URL', { default: '' });
const GSP_GSTIN = defineString('GSP_GSTIN', { default: '' });
const GSP_USERNAME = defineString('GSP_USERNAME', { default: '' });
const MOCK_IRP_KEY = defineString('MOCK_IRP_KEY', { default: 'mock-irp-local-signing-key-change-me-0123' });
// Secrets: the deploy script stores the placeholder "unset" until real values are set.
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');
const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');
const WHATSAPP_TOKEN = defineSecret('WHATSAPP_TOKEN');
const GSP_CLIENT_ID = defineSecret('GSP_CLIENT_ID');
const GSP_CLIENT_SECRET = defineSecret('GSP_CLIENT_SECRET');
const GSP_PASSWORD = defineSecret('GSP_PASSWORD');

const isSet = (v: string) => !!v && v !== 'unset';
const razorpay = () => {
  if (PAYMENTS_MODE.value() !== 'razorpay' && PAYOUTS_MODE.value() !== 'razorpayx') throw new HttpsError('failed-precondition', 'Online payment is not switched on');
  if (!isSet(RAZORPAY_KEY_SECRET.value())) throw new HttpsError('failed-precondition', 'Razorpay keys are not set yet');
  return new RazorpayClient({ keyId: RAZORPAY_KEY_ID.value(), keySecret: RAZORPAY_KEY_SECRET.value(), webhookSecret: RAZORPAY_WEBHOOK_SECRET.value() });
};

/* ---------------- status (no secret values) ---------------- */
export const integrationStatus = onCall({ secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, WHATSAPP_TOKEN, GSP_CLIENT_SECRET] }, async (req) => {
  const c = caller(req);
  if (c.role !== 'super_admin' && c.role !== 'seller') throw new HttpsError('permission-denied', 'Owner or admin only');
  const missing = (pairs: [string, string][]) => pairs.filter(([, v]) => !isSet(v)).map(([k]) => k);
  return {
    payments: { mode: PAYMENTS_MODE.value(), missing: PAYMENTS_MODE.value() === 'razorpay' ? missing([['RAZORPAY_KEY_ID', RAZORPAY_KEY_ID.value()], ['RAZORPAY_KEY_SECRET', RAZORPAY_KEY_SECRET.value()], ['RAZORPAY_WEBHOOK_SECRET', RAZORPAY_WEBHOOK_SECRET.value()], ['PUBLIC_WEB_URL', PUBLIC_WEB_URL.value()]]) : [], testKeys: RAZORPAY_KEY_ID.value().startsWith('rzp_test_') },
    payouts: { mode: PAYOUTS_MODE.value(), missing: PAYOUTS_MODE.value() === 'razorpayx' ? missing([['RAZORPAY_KEY_ID', RAZORPAY_KEY_ID.value()], ['RAZORPAY_KEY_SECRET', RAZORPAY_KEY_SECRET.value()], ['RAZORPAYX_ACCOUNT', RAZORPAYX_ACCOUNT.value()]]) : [] },
    whatsapp: { mode: WHATSAPP_MODE.value(), missing: WHATSAPP_MODE.value() === 'cloud' ? missing([['WHATSAPP_TOKEN', WHATSAPP_TOKEN.value()], ['WHATSAPP_PHONE_ID', WHATSAPP_PHONE_ID.value()]]) : [] },
    irn: { mode: IRN_MODE.value(), missing: IRN_MODE.value() === 'gsp' ? missing([['GSP_BASE_URL', GSP_BASE_URL.value()], ['GSP_GSTIN', GSP_GSTIN.value()], ['GSP_USERNAME', GSP_USERNAME.value()], ['GSP_CLIENT_SECRET', GSP_CLIENT_SECRET.value()]]) : [] },
    webhookUrl: `https://${process.env.FUNCTION_REGION ?? 'asia-south1'}-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/razorpayWebhook`,
  };
});

/* ---------------- online payment: session → link → webhook → order ---------------- */
export const startOnlinePayment = onCall({ secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET], timeoutSeconds: 30 }, async (req) => {
  const c = caller(req);
  if (c.role !== 'customer' || c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in with your mobile number');
  if (PAYMENTS_MODE.value() !== 'razorpay') throw new HttpsError('failed-precondition', 'Online payment is not switched on');
  const d = (req.data ?? {}) as OrderReq & { payable?: number };
  if (d.paymentMethod !== 'UPI_INTENT' && d.paymentMethod !== 'CARD') throw new HttpsError('invalid-argument', 'Choose UPI or card');
  const payable = Number(d.payable);
  if (!Number.isSafeInteger(payable) || payable < 100) throw new HttpsError('invalid-argument', 'Refresh the cart and try again');
  const rz = razorpay();
  const ref = db.collection(COL.paymentSessions).doc(`ps_${randomId(9)}`);
  const user = await db.collection(COL.users).doc(c.uid).get();
  const phone = (req.auth?.token.phone_number as string | undefined) ?? null;
  const link = await rz.createPaymentLink({
    amount: payable,
    referenceId: ref.id,
    description: `${BRAND.name} order`,
    customer: { name: (user.get('displayName') as string | null) ?? null, contact: phone },
    callbackUrl: `${PUBLIC_WEB_URL.value().replace(/\/$/, '')}/shop/pay?session=${ref.id}`,
    notes: { sessionId: ref.id, uid: c.uid },
  });
  await ref.create({ uid: c.uid, phone, request: { addressId: d.addressId, storeId: d.storeId, items: d.items, paymentMethod: d.paymentMethod, couponCode: d.couponCode ?? null, tip: d.tip ?? 0, slot: d.slot ?? null }, payable, linkId: link.id, url: link.short_url, status: 'AWAITING', orderId: null, paymentId: null, error: null, createdAt: FieldValue.serverTimestamp(), expireAt: Timestamp.fromMillis(Date.now() + 24 * 3_600_000) });
  return { sessionId: ref.id, url: link.short_url, testMode: rz.isTestMode };
});

export const paymentSessionStatus = onCall(async (req) => {
  const c = caller(req);
  const s = await db.collection(COL.paymentSessions).doc(id(req.data?.sessionId, 'sessionId')).get();
  if (!s.exists || s.get('uid') !== c.uid) throw new HttpsError('not-found', 'Payment not found');
  return { status: s.get('status') as string, orderId: (s.get('orderId') as string | null) ?? null, error: (s.get('error') as string | null) ?? null, url: s.get('url') as string };
});

/** Payment captured: place the order exactly as the customer asked; refund if that is no longer possible. */
async function settleSession(sessionId: string, paymentId: string, amountPaid: number) {
  const ref = db.collection(COL.paymentSessions).doc(sessionId);
  const claimed = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('status') !== 'AWAITING') return null;
    tx.update(ref, { status: 'PLACING', paymentId });
    return s.data()!;
  });
  if (!claimed) return;
  const c: Caller = { uid: String(claimed.uid), role: 'customer', claims: {} as Caller['claims'], isAnonymous: false };
  try {
    if (amountPaid !== Number(claimed.payable)) throw new HttpsError('failed-precondition', 'The amount paid does not match the cart');
    const out = await placeOrderFor(c, { ...(claimed.request as OrderReq), paid: { providerRef: paymentId, amount: amountPaid } } as OrderReq, (claimed.phone as string | null) ?? null);
    await ref.update({ status: 'PLACED', orderId: out!.orderId });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    logger.warn('payment.place_failed', { sessionId, why });
    let refundId: string | null = null;
    try {
      refundId = (await razorpay().refund(paymentId, amountPaid, { sessionId, reason: 'order could not be placed' })).id;
    } catch (re) {
      logger.error('payment.refund_failed', { sessionId, err: re instanceof Error ? re.message : String(re) });
    }
    await ref.update({ status: refundId ? 'REFUNDED' : 'FAILED', error: `${why}${refundId ? ' — your money is being refunded to the same account.' : ' — please contact the shop.'}`, refundId });
  }
}

export const razorpayWebhook = onRequest({ secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET], cors: false }, async (req, res) => {
  if (req.method !== 'POST') return void res.status(405).send('POST only');
  const raw = (req as unknown as { rawBody?: Buffer }).rawBody?.toString('utf8') ?? '';
  let rz: RazorpayClient;
  try {
    rz = razorpay();
  } catch {
    return void res.status(503).send('not configured');
  }
  if (!(await rz.verifyWebhook(raw, req.get('x-razorpay-signature')))) return void res.status(401).send('bad signature');
  const eventId = req.get('x-razorpay-event-id') ?? `${Date.now()}`;
  const seen = db.collection(COL.webhookEvents).doc(`rzp_${eventId}`);
  try {
    await seen.create({ at: FieldValue.serverTimestamp(), expireAt: Timestamp.fromMillis(Date.now() + 30 * 86_400_000) });
  } catch {
    return void res.status(200).send('duplicate');
  }
  const ev = JSON.parse(raw) as RazorpayWebhook;
  try {
    if (ev.event === 'payment_link.paid') {
      const link = ev.payload.payment_link!.entity;
      const pay = ev.payload.payment!.entity;
      await settleSession(link.reference_id, pay.id, pay.amount);
    } else if (ev.event === 'payment_link.expired' || ev.event === 'payment_link.cancelled') {
      const ref = db.collection(COL.paymentSessions).doc(ev.payload.payment_link!.entity.reference_id);
      await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (s.exists && s.get('status') === 'AWAITING') tx.update(ref, { status: 'EXPIRED', error: 'The payment link expired. Nothing was charged.' });
      });
    } else if (ev.event.startsWith('payout.')) {
      await settlePayout(ev.payload.payout!.entity);
    }
    res.status(200).send('ok');
  } catch (e) {
    logger.error('webhook.failed', { event: ev.event, err: e instanceof Error ? e.message : String(e) });
    await seen.delete(); // let Razorpay retry
    res.status(500).send('retry');
  }
});

/* ---------------- rider payouts by RazorpayX ---------------- */
async function settlePayout(p: { id: string; reference_id: string; status: string; utr?: string | null; failure_reason?: string | null }) {
  const ref = db.collection(COL.payouts).doc(p.reference_id);
  await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists) return;
    const failed = ['failed', 'reversed', 'rejected', 'cancelled'].includes(p.status);
    tx.update(ref, { providerStatus: p.status, utr: p.utr ?? null, reference: p.utr ?? d.get('reference'), failureReason: p.failure_reason ?? null });
    if (failed && !d.get('restored')) {
      tx.update(db.collection(COL.riders).doc(String(d.get('riderUid'))), { earningsBalance: FieldValue.increment(Number(d.get('amount'))) });
      tx.update(ref, { restored: true });
    }
  });
}

export const onPayoutCreated = onDocumentCreated({ document: `${COL.payouts}/{payoutId}`, secrets: [RAZORPAY_KEY_SECRET] }, async (event) => {
  const d = event.data?.data();
  if (!d || d.sendVia !== 'razorpayx') return;
  const ref = event.data!.ref;
  try {
    if (PAYOUTS_MODE.value() !== 'razorpayx') throw new Error('RazorpayX payouts are switched off');
    const x = new RazorpayXClient({ keyId: RAZORPAY_KEY_ID.value(), keySecret: RAZORPAY_KEY_SECRET.value(), accountNumber: RAZORPAYX_ACCOUNT.value() });
    const r = await x.payout({ amount: Number(d.amount), referenceId: ref.id, to: d.destination, contactRef: String(d.riderUid), narration: `${BRAND.shortName} rider pay` });
    await ref.update({ providerId: r.id, providerStatus: r.status, utr: r.utr ?? null });
  } catch (e) {
    await settlePayout({ id: '', reference_id: ref.id, status: 'failed', failure_reason: e instanceof Error ? e.message : String(e) });
  }
});

/* ---------------- WhatsApp Business ---------------- */
export const onNotifyWhatsApp = onDocumentCreated({ document: `${COL.notifications}/{id}`, secrets: [WHATSAPP_TOKEN] }, async (event) => {
  const n = event.data?.data();
  if (!n || WHATSAPP_MODE.value() !== 'cloud' || n.audience !== 'USER' || n.kind !== 'ORDER' || !isSet(WHATSAPP_TOKEN.value())) return;
  const user = await db.collection(COL.users).doc(String(n.uid)).get();
  const phone = user.get('phone') as string | undefined;
  if (!phone || user.get('whatsappOptOut') === true) return;
  try {
    await new WhatsAppClient({ token: WHATSAPP_TOKEN.value(), phoneNumberId: WHATSAPP_PHONE_ID.value(), language: WHATSAPP_LANG.value() }).sendTemplate(phone, WA_TEMPLATES.orderUpdate, [String(n.title), String(n.body)]);
  } catch (e) {
    logger.warn('whatsapp.send_failed', { err: e instanceof Error ? e.message : String(e) });
  }
});

export const sendKhataReminder = onCall({ secrets: [WHATSAPP_TOKEN] }, async (req) => {
  const c = caller(req);
  const acc = await db.collection(COL.khataAccounts).doc(id(req.data?.accountId, 'accountId')).get();
  if (!acc.exists) throw new HttpsError('not-found', 'Khata not found');
  const vendorId = String(acc.get('vendorId'));
  if (!((c.role === 'seller' || c.role === 'staff') && c.claims.vendorId === vendorId)) throw new HttpsError('permission-denied', 'Only the shop can send reminders');
  if (WHATSAPP_MODE.value() !== 'cloud' || !isSet(WHATSAPP_TOKEN.value())) return { sent: false };
  const balance = Number(acc.get('balance') ?? 0);
  if (balance <= 0) throw new HttpsError('failed-precondition', 'Nothing is due');
  const vendor = await db.collection(COL.vendors).doc(vendorId).get();
  const shop = String(vendor.get('tradeName') ?? BRAND.name);
  await new WhatsAppClient({ token: WHATSAPP_TOKEN.value(), phoneNumberId: WHATSAPP_PHONE_ID.value(), language: WHATSAPP_LANG.value() }).sendTemplate(String(acc.get('phone')), WA_TEMPLATES.khataReminder, [String(acc.get('name')), `₹${(balance / 100).toFixed(2)}`, shop]);
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: 'khata.reminder', target: { collection: COL.khataAccounts, id: acc.id }, after: { balance, text: khataReminderText({ name: String(acc.get('name')), balance }, shop).slice(0, 60) }, vendorId });
  return { sent: true };
});

/* ---------------- e-invoice IRN through a GSP ---------------- */
export const onInvoiceIrn = onDocumentCreated({ document: `${COL.invoices}/{invoiceId}`, secrets: [GSP_CLIENT_ID, GSP_CLIENT_SECRET, GSP_PASSWORD], timeoutSeconds: 120, memory: '512MiB' }, async (event) => {
  const d = event.data?.data();
  if (!d || IRN_MODE.value() !== 'gsp' || d.kind !== 'B2B' || d.irn) return;
  const ref = event.data!.ref;
  const comp = JSON.parse(String(d.computationJson)) as InvoiceComputation;
  const seller = d.sellerSnapshot as { legalName: string; tradeName: string; gstin: string | null; fssaiLicenseNo: string | null; address: string; stateCode: string };
  const buyer = d.buyer as { name: string | null; gstin: string | null; address: string | null; placeOfSupplyStateCode: string };
  if (!seller.gstin || !buyer.gstin) return;
  const pin = (s: string | null | undefined) => /\b[1-9]\d{5}\b/.exec(s ?? '')?.[0];
  const store = await db.collection(COL.stores).doc(String(d.storeId)).get();
  const storeName = String(store.get('name') ?? '');
  try {
    const payload = new MockGstProvider({ mockSigningKey: MOCK_IRP_KEY.value() }).buildEInvoice({
      computation: comp,
      docType: 'INV',
      docNo: String(d.invoiceNo),
      docDate: (d.issuedAt as Timestamp).toDate(),
      seller: { legalName: seller.legalName, tradeName: seller.tradeName, gstin: seller.gstin, addr1: seller.address.slice(0, 100), location: storeName.slice(0, 50), pincode: pin(seller.address) ?? '302001', stateCode: seller.stateCode },
      buyer: { legalName: buyer.name ?? 'Registered buyer', gstin: buyer.gstin, addr1: buyer.address ?? 'Counter sale', location: storeName.slice(0, 50), pincode: pin(buyer.address) ?? pin(seller.address) ?? '302001', stateCode: buyer.gstin.slice(0, 2) },
    });
    const gsp = new GspIrnClient({ baseUrl: GSP_BASE_URL.value(), clientId: GSP_CLIENT_ID.value(), clientSecret: GSP_CLIENT_SECRET.value(), gstin: GSP_GSTIN.value() || seller.gstin, username: GSP_USERNAME.value(), password: GSP_PASSWORD.value() });
    const reg = await gsp.register(payload);
    await finaliseInvoice(ref.id, String(d.invoiceNo), comp, seller, buyer, storeName, null, d.paymentMethod as PaymentMethod, String(d.orderId), String(d.vendorId), { registration: reg, payload });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    logger.error('irn.failed', { invoiceId: ref.id, why });
    await ref.update({ irnError: why.slice(0, 300) });
  }
});

/* ---------------- housekeeping ---------------- */
export const expirePaymentSessions = onSchedule({ schedule: 'every 30 minutes', timeZone: 'Asia/Kolkata' }, async () => {
  const old = await db.collection(COL.paymentSessions).where('status', '==', 'AWAITING').where('createdAt', '<', Timestamp.fromMillis(Date.now() - 45 * 60_000)).limit(200).get();
  for (const s of old.docs) await s.ref.update({ status: 'EXPIRED', error: 'The payment was not completed. Nothing was charged.' });
});
