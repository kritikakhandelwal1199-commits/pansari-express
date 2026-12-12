/**
 * Security rules tests — run against the Firestore emulator:
 *   npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc, serverTimestamp, Timestamp, collection, query, where, getDocs } from 'firebase/firestore';

let env: RulesTestEnvironment;
const now = () => Math.floor(Date.now() / 1000);

const ctx = {
  public: () => env.unauthenticatedContext().firestore(),
  anon: (uid = 'anon1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore(),
  guest: (uid = 'guest1', storeId = 'S1', exp = now() + 3600) =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' }, role: 'temp_qr_guest', scopedStoreId: storeId, qrExp: exp }).firestore(),
  upgradedGuest: (uid = 'guest1') =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'phone' }, phone_number: '+919999999999', role: 'temp_qr_guest', scopedStoreId: 'S1', qrExp: now() + 3600 }).firestore(),
  customer: (uid = 'cust1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'phone' }, phone_number: '+919999999999' }).firestore(),
  seller: (vendorId = 'V1', uid = 'seller1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'phone' }, role: 'seller', vendorId, storeIds: [] }).firestore(),
  staff: (storeIds = ['S1'], uid = 'staff1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'phone' }, role: 'staff', vendorId: 'V1', storeIds }).firestore(),
  rider: (uid = 'rider1') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'phone' }, phone_number: '+918888888888', role: 'rider' }).firestore(),
  superAdmin: () => env.authenticatedContext('admin1', { firebase: { sign_in_provider: 'phone' }, role: 'super_admin' }).firestore(),
};

const inv = (storeId: string, productId: string, vendorId = 'V1') => ({
  storeId, vendorId, productId, productName: 'Kapur', sellingPrice: 8500, mrp: 9500, onHand: 12, reorderThreshold: 5,
  aisleBinCode: 'A1-R1', isListed: true, lowStock: false, nearestExpiry: null, nextBatchNumber: 'B-01', updatedAt: Timestamp.now(),
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-pansari',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'stores/S1'), { storeId: 'S1', vendorId: 'V1', name: 'Johari Bazaar', stateCode: '08', qrKeyVersion: 1, isActive: true });
    await setDoc(doc(db, 'stores/S2'), { storeId: 'S2', vendorId: 'V1', name: 'Malviya Nagar', stateCode: '08', qrKeyVersion: 1, isActive: true });
    await setDoc(doc(db, 'store_inventory/S1_p12'), inv('S1', 'p12'));
    await setDoc(doc(db, 'store_inventory/S2_p12'), inv('S2', 'p12'));
    await setDoc(doc(db, 'store_inventory/S1_p13'), { ...inv('S1', 'p13'), isListed: false });
    await setDoc(doc(db, 'order_secrets/o1'), { customerUid: 'cust1', deliveryOtp: '4821' });
    await setDoc(doc(db, 'wallet_txns/w1'), { uid: 'cust1', kind: 'TOPUP', amount: 10000, balanceAfter: 10000 });
    await setDoc(doc(db, 'store_inventory/S1_p12/batches/b1'), { batchId: 'b1', storeId: 'S1', vendorId: 'V1', productId: 'p12', purchasePrice: 6000, qty: 12 });
    await setDoc(doc(db, 'orders/o1'), { orderId: 'o1', storeId: 'S1', vendorId: 'V1', customerUid: 'cust1', guestUid: null, riderUid: null });
    await setDoc(doc(db, 'riders/rider1'), { uid: 'rider1', kycStatus: 'PENDING', isOnline: false, lastLocation: null, lastSeenAt: null, codCashInHand: 0 });
  });
});

describe('public + anonymous', () => {
  it('anyone can read the public store card', async () => {
    await assertSucceeds(getDoc(doc(ctx.public(), 'stores/S1')));
  });
  it('anyone can browse listed shelf rows, but not unlisted rows or batches', async () => {
    await assertSucceeds(getDoc(doc(ctx.public(), 'store_inventory/S1_p12')));
    await assertSucceeds(getDocs(query(collection(ctx.public(), 'store_inventory'), where('storeId', '==', 'S1'), where('isListed', '==', true))));
    await assertFails(getDoc(doc(ctx.public(), 'store_inventory/S1_p13')));
    await assertFails(getDoc(doc(ctx.anon(), 'store_inventory/S1_p12/batches/b1')));
  });
  it('nobody can write audit logs or counters from a client', async () => {
    await assertFails(setDoc(doc(ctx.superAdmin(), 'audit_logs/x'), { a: 1 }));
    await assertFails(getDoc(doc(ctx.superAdmin(), 'counters/V1_2026-27')));
  });
});

describe('temp_qr_guest scoping', () => {
  it('reads listed stock but never unlisted rows', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.guest(), 'store_inventory'), where('storeId', '==', 'S1'), where('isListed', '==', true))));
    await assertFails(getDocs(query(collection(ctx.guest(), 'store_inventory'), where('storeId', '==', 'S1'))));
  });
  it('cannot see batches (purchase price)', async () => {
    await assertFails(getDoc(doc(ctx.guest(), 'store_inventory/S1_p12/batches/b1')));
  });
  it('loses access once the session expires', async () => {
    // Listed rows are public on purpose (browse before login); an expired guest can't make a cart or see batches.
    const cart = { cartId: 'cx', storeId: 'S1', vendorId: 'V1', guestUid: 'guest1', items: [{ productId: 'p12', qty: 1 }], status: 'OPEN', createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 9 * 60 * 1000) };
    await assertFails(setDoc(doc(ctx.guest('guest1', 'S1', now() - 10), 'temp_carts/cx'), cart));
    await assertFails(getDoc(doc(ctx.guest('guest1', 'S1', now() - 10), 'store_inventory/S1_p13')));
  });
  it('cannot change price or stock', async () => {
    await assertFails(updateDoc(doc(ctx.guest(), 'store_inventory/S1_p12'), { sellingPrice: 1 }));
  });
  it('creates a 10-minute cart only for its own store', async () => {
    const ok = { cartId: 'c1', storeId: 'S1', vendorId: 'V1', guestUid: 'guest1', items: [{ productId: 'p12', qty: 1 }], status: 'OPEN', createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 9 * 60 * 1000) };
    await assertSucceeds(setDoc(doc(ctx.guest(), 'temp_carts/c1'), ok));
    await assertFails(setDoc(doc(ctx.guest(), 'temp_carts/c2'), { ...ok, cartId: 'c2', storeId: 'S2' }));
    await assertFails(setDoc(doc(ctx.guest(), 'temp_carts/c3'), { ...ok, cartId: 'c3', expiresAt: Timestamp.fromMillis(Date.now() + 30 * 60 * 1000) }));
    await assertFails(setDoc(doc(ctx.guest(), 'temp_carts/c4'), { ...ok, cartId: 'c4', unitPrice: 1 }));
    await assertFails(setDoc(doc(ctx.guest('guest2'), 'temp_carts/c5'), { ...ok, cartId: 'c5' }));
    await assertFails(updateDoc(doc(ctx.guest(), 'temp_carts/c1'), { status: 'CONSUMED' }));
    await assertSucceeds(updateDoc(doc(ctx.guest(), 'temp_carts/c1'), { status: 'CHECKOUT_PENDING' }));
  });
  it('an upgraded guest becomes a customer, not a scoped guest', async () => {
    await assertSucceeds(getDoc(doc(ctx.upgradedGuest(), 'store_inventory/S2_p12')));
    await assertFails(getDoc(doc(ctx.upgradedGuest(), 'store_inventory/S1_p12/batches/b1')));
  });
});

describe('sellers and staff', () => {
  it('seller edits shelf metadata but never price or stock', async () => {
    await assertSucceeds(updateDoc(doc(ctx.seller(), 'store_inventory/S1_p12'), { aisleBinCode: 'B2-R4', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(ctx.seller(), 'store_inventory/S1_p12'), { sellingPrice: 100, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(ctx.seller(), 'store_inventory/S1_p12'), { onHand: 999, updatedAt: serverTimestamp() }));
  });
  it('another vendor is locked out', async () => {
    await assertFails(getDoc(doc(ctx.seller('V2'), 'store_inventory/S1_p13'))); // unlisted row
    await assertFails(getDoc(doc(ctx.seller('V2'), 'store_inventory/S1_p12/batches/b1')));
    await assertFails(updateDoc(doc(ctx.seller('V2'), 'store_inventory/S1_p12'), { aisleBinCode: 'X', updatedAt: serverTimestamp() }));
  });
  it('staff only operate their own stores', async () => {
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'store_inventory/S1_p12/batches/b1')));
    await assertSucceeds(updateDoc(doc(ctx.staff(['S1']), 'store_inventory/S1_p12'), { isListed: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(ctx.staff(['S1']), 'store_inventory/S2_p12'), { isListed: false, updatedAt: serverTimestamp() }));
  });
  it('no client can write orders or invoices', async () => {
    await assertFails(setDoc(doc(ctx.seller(), 'orders/o2'), { storeId: 'S1', vendorId: 'V1' }));
    await assertFails(setDoc(doc(ctx.seller(), 'invoices/i1'), { storeId: 'S1', vendorId: 'V1' }));
  });
});

describe('customers', () => {
  it('read their own order only', async () => {
    await assertSucceeds(getDoc(doc(ctx.customer('cust1'), 'orders/o1')));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'orders/o1')));
  });
  it('cannot give themselves wallet money or a role', async () => {
    const base = { uid: 'cust1', displayName: 'Neha', phone: '+919999999999', email: null, roleMirror: 'customer', addresses: [], loyaltyPoints: 0, walletBalance: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertFails(setDoc(doc(ctx.customer('cust1'), 'users/cust1'), { ...base, walletBalance: 100000 }));
    await assertFails(setDoc(doc(ctx.customer('cust1'), 'users/cust1'), { ...base, roleMirror: 'super_admin' }));
    await assertSucceeds(setDoc(doc(ctx.customer('cust1'), 'users/cust1'), base));
    await assertFails(updateDoc(doc(ctx.customer('cust1'), 'users/cust1'), { loyaltyPoints: 500 }));
    await assertFails(updateDoc(doc(ctx.customer('cust1'), 'users/cust1'), { walletBalance: 99999, updatedAt: serverTimestamp() }));
  });
  it('see their own delivery code and wallet history only', async () => {
    await assertSucceeds(getDoc(doc(ctx.customer('cust1'), 'order_secrets/o1')));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'order_secrets/o1')));
    await assertFails(getDoc(doc(ctx.seller(), 'order_secrets/o1')));
    await assertSucceeds(getDoc(doc(ctx.customer('cust1'), 'wallet_txns/w1')));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'wallet_txns/w1')));
    await assertFails(setDoc(doc(ctx.customer('cust1'), 'wallet_txns/w2'), { uid: 'cust1', amount: 5000 }));
  });
  it('raise tickets only through the function; the shop reads tickets for its stores', async () => {
    await assertFails(setDoc(doc(ctx.customer('cust1'), 'support_tickets/t0'), { createdBy: 'cust1', creatorRole: 'customer', status: 'OPEN' }));
    await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'support_tickets/t1'), { createdBy: 'cust1', vendorId: 'V1', storeId: 'S1', status: 'OPEN' }));
    await assertSucceeds(getDoc(doc(ctx.customer('cust1'), 'support_tickets/t1')));
    await assertSucceeds(getDoc(doc(ctx.seller(), 'support_tickets/t1')));
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'support_tickets/t1')));
    await assertFails(getDoc(doc(ctx.staff(['S2'], 'staff2'), 'support_tickets/t1')));
    await assertFails(getDoc(doc(ctx.seller('V2', 'seller2'), 'support_tickets/t1')));
  });
});

describe('riders', () => {
  it('cannot go online before KYC is verified, and cannot touch COD balance', async () => {
    await assertFails(updateDoc(doc(ctx.rider(), 'riders/rider1'), { isOnline: true, lastSeenAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(ctx.rider(), 'riders/rider1'), { codCashInHand: -5000, lastSeenAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(ctx.rider(), 'riders/rider1'), { lastLocation: { lat: 26.9, lng: 75.8 }, lastSeenAt: serverTimestamp() }));
  });
});

describe('super admin tax master', () => {
  it('accepts only legal GST slabs and valid HSN ids', async () => {
    const row = { hsnCode: '2914', description: 'Camphor', gstSlab: 18, cessRate: 0, updatedBy: 'admin1', updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(ctx.superAdmin(), 'hsn_master/2914'), row));
    await assertFails(setDoc(doc(ctx.superAdmin(), 'hsn_master/2914'), { ...row, gstSlab: 7 }));
    await assertFails(setDoc(doc(ctx.superAdmin(), 'hsn_master/123'), { ...row, hsnCode: '123' }));
    await assertFails(setDoc(doc(ctx.seller(), 'hsn_master/2914'), row));
  });
});

describe('phase 4 — riders, COD cash, KYC', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'riders/rider2'), { uid: 'rider2', name: 'Vikram', vendorId: 'V1', homeStoreId: 'S1', kycStatus: 'VERIFIED', isOnline: true, lastLocation: null, lastSeenAt: null, codCashInHand: 19500, activeOrderIds: ['o1'] });
      await setDoc(doc(db, 'riders/rider3'), { uid: 'rider3', name: 'Asha', vendorId: 'V1', homeStoreId: 'S1', kycStatus: 'VERIFIED', isOnline: true, lastLocation: null, lastSeenAt: null, codCashInHand: 0, activeOrderIds: [] });
      await setDoc(doc(db, 'rider_cash_ledger/c1'), { riderUid: 'rider2', vendorId: 'V1', storeId: 'S1', kind: 'COLLECT', amount: 19500, balanceAfter: 19500, orderId: 'o1', confirmedBy: null });
    });
  });

  it('store operators see riders of their own store only', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.staff(['S1']), 'riders'), where('vendorId', '==', 'V1'), where('homeStoreId', '==', 'S1'))));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'riders/rider2')));
    await assertFails(getDoc(doc(ctx.customer(), 'riders/rider2')));
    await assertSucceeds(getDoc(doc(ctx.seller(), 'riders/rider2')));
  });

  it('a rider cannot go off shift while carrying orders, or touch cash fields', async () => {
    await assertFails(updateDoc(doc(ctx.rider('rider2'), 'riders/rider2'), { isOnline: false, lastSeenAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(ctx.rider('rider3'), 'riders/rider3'), { isOnline: false, lastSeenAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(ctx.rider('rider2'), 'riders/rider2'), { codCashInHand: 0, lastSeenAt: serverTimestamp() }));
  });

  it('COD cash ledger: rider and their store read, nobody writes', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.rider('rider2'), 'rider_cash_ledger'), where('riderUid', '==', 'rider2'))));
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'rider_cash_ledger/c1')));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'rider_cash_ledger/c1')));
    await assertFails(getDoc(doc(ctx.rider('rider3'), 'rider_cash_ledger/c1')));
    await assertFails(setDoc(doc(ctx.rider('rider2'), 'rider_cash_ledger/c2'), { riderUid: 'rider2', vendorId: 'V1', storeId: 'S1', kind: 'DEPOSIT', amount: -19500 }));
  });

  it('KYC upload: rider documents only, Aadhaar must be confirmed masked', async () => {
    const base = (docType: string, extra: Record<string, unknown> = {}) => ({ ownerUid: 'rider2', ownerType: 'RIDER', vendorId: null, docType, storagePath: 'kyc/rider2/x.jpg', fileName: 'x.jpg', status: 'PENDING', reviewerUid: null, reviewNote: null, reviewedAt: null, createdAt: serverTimestamp(), ...extra });
    const db = ctx.rider('rider2');
    await assertFails(setDoc(doc(db, 'kyc_documents/k1'), base('AADHAAR_MASKED')));
    await assertSucceeds(setDoc(doc(db, 'kyc_documents/k2'), base('AADHAAR_MASKED', { maskedConfirmed: true })));
    await assertSucceeds(setDoc(doc(db, 'kyc_documents/k3'), base('DRIVING_LICENSE')));
    await assertFails(setDoc(doc(db, 'kyc_documents/k4'), base('GSTIN_CERT')));
    await assertFails(setDoc(doc(db, 'kyc_documents/k5'), base('DRIVING_LICENSE', { status: 'VERIFIED' })));
  });
});

describe('Phase 5 · khata (udhaar)', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'khata_accounts/V1_9999999999'), { vendorId: 'V1', name: 'Priya', phone: '+919999999999', balance: 32000, creditLimit: 300000 });
      await setDoc(doc(db, 'khata_accounts/V2_9876543210'), { vendorId: 'V2', name: 'Other shop customer', phone: '+919876543210', balance: 100, creditLimit: 0 });
      await setDoc(doc(db, 'khata_entries/e1'), { accountId: 'V1_9999999999', vendorId: 'V1', phone: '+919999999999', kind: 'OPENING', amount: 32000, balanceAfter: 32000, at: Timestamp.now() });
    });
  });
  it('the shop reads its own khata, not another shop’s', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.seller(), 'khata_accounts'), where('vendorId', '==', 'V1'))));
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'khata_accounts/V1_9999999999')));
    await assertFails(getDoc(doc(ctx.seller(), 'khata_accounts/V2_9876543210')));
    await assertSucceeds(getDocs(query(collection(ctx.staff(['S2']), 'khata_entries'), where('vendorId', '==', 'V1'), where('accountId', '==', 'V1_9999999999'))));
  });
  it('a customer sees only the khata on their own mobile number', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'khata_accounts'), where('phone', '==', '+919999999999'))));
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'khata_entries'), where('phone', '==', '+919999999999'))));
    await assertFails(getDoc(doc(ctx.customer(), 'khata_accounts/V2_9876543210')));
    await assertFails(getDoc(doc(ctx.rider(), 'khata_accounts/V1_9999999999')));
    await assertFails(getDoc(doc(ctx.anon(), 'khata_accounts/V1_9999999999')));
  });
  it('nobody writes balances from a client', async () => {
    await assertFails(updateDoc(doc(ctx.seller(), 'khata_accounts/V1_9999999999'), { balance: 0 }));
    await assertFails(setDoc(doc(ctx.customer(), 'khata_entries/e2'), { accountId: 'V1_9999999999', vendorId: 'V1', phone: '+919999999999', kind: 'PAYMENT', amount: -32000 }));
    await assertFails(setDoc(doc(ctx.superAdmin(), 'khata_accounts/V1_1111111111'), { vendorId: 'V1', balance: 0 }));
  });
});

describe('Phase 6 · offers, ratings, notifications, devices', () => {
  const compliance = () => env.authenticatedContext('comp1', { firebase: { sign_in_provider: 'phone' }, role: 'compliance' }).firestore();
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'banners/b1'), { vendorId: 'V1', active: true, title: 'Diwali', placement: 'HOME' });
      await setDoc(doc(db, 'banners/b2'), { vendorId: 'V1', active: false, title: 'Old', placement: 'HOME' });
      await setDoc(doc(db, 'sales/s1'), { vendorId: 'V1', active: true, percentOff: 10 });
      await setDoc(doc(db, 'coupons/V1_FREEDEL'), { vendorId: 'V1', code: 'FREEDEL', active: true, visible: true });
      await setDoc(doc(db, 'coupons/V1_SECRET'), { vendorId: 'V1', code: 'SECRET', active: true, visible: false });
      await setDoc(doc(db, 'ratings/o1'), { vendorId: 'V1', storeId: 'S1', customerUid: 'cust1', stars: 5, atMs: 1 });
      await setDoc(doc(db, 'notifications/n1'), { audience: 'USER', uid: 'cust1', vendorId: null, storeId: null, role: null, title: 'Order accepted', atMs: 2 });
      await setDoc(doc(db, 'notifications/n2'), { audience: 'STORE', uid: null, vendorId: 'V1', storeId: 'S1', role: null, title: 'New order', atMs: 3 });
      await setDoc(doc(db, 'notifications/n3'), { audience: 'ROLE', uid: null, vendorId: null, storeId: null, role: 'compliance', title: 'Document to check', atMs: 4 });
      await setDoc(doc(db, 'notifications/n4'), { audience: 'VENDOR', uid: null, vendorId: 'V1', storeId: null, role: null, title: 'Holi offer', atMs: 5 });
      await setDoc(doc(db, 'users/cust1/devices/' + 'a'.repeat(24)), { label: 'Chrome on Android', platform: 'web' });
      await setDoc(doc(db, 'push_tokens/t1'), { token: 'secret-token', uid: 'cust1' });
      await setDoc(doc(db, 'auth_pins/cust1'), { hash: 'h', salt: 's', fails: 0 });
      await setDoc(doc(db, 'auth_devices/cust1_' + 'a'.repeat(24)), { uid: 'cust1', secretHash: 'x' });
      await setDoc(doc(db, 'auth_codes/abc'), { uid: 'cust1', codeHash: 'x' });
      await setDoc(doc(db, 'audit_logs/l1'), { action: 'auth.login', vendorId: 'V1', actorUid: 'staff1', at: Timestamp.now() });
      await setDoc(doc(db, 'audit_logs/l2'), { action: 'role.set', actorUid: 'admin1', at: Timestamp.now() });
    });
  });
  it('shoppers see live banners, sales and visible codes; never hidden codes or switched-off banners', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.public(), 'banners'), where('vendorId', '==', 'V1'), where('active', '==', true))));
    await assertSucceeds(getDocs(query(collection(ctx.public(), 'sales'), where('vendorId', '==', 'V1'), where('active', '==', true))));
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'coupons'), where('vendorId', '==', 'V1'), where('active', '==', true), where('visible', '==', true))));
    await assertFails(getDoc(doc(ctx.customer(), 'coupons/V1_SECRET')));
    await assertFails(getDoc(doc(ctx.public(), 'banners/b2')));
    await assertSucceeds(getDocs(query(collection(ctx.seller(), 'banners'), where('vendorId', '==', 'V1'))));
    await assertFails(getDocs(query(collection(ctx.seller('V2'), 'banners'), where('vendorId', '==', 'V1'))));
  });
  it('nobody writes offers, ratings or notifications from a client', async () => {
    await assertFails(setDoc(doc(ctx.seller(), 'banners/b3'), { vendorId: 'V1', active: true }));
    await assertFails(updateDoc(doc(ctx.seller(), 'coupons/V1_FREEDEL'), { usedCount: 0 }));
    await assertFails(setDoc(doc(ctx.customer(), 'ratings/o2'), { vendorId: 'V1', storeId: 'S1', stars: 1 }));
    await assertFails(setDoc(doc(ctx.customer(), 'notifications/n9'), { audience: 'USER', uid: 'cust1' }));
    await assertFails(setDoc(doc(ctx.customer(), 'users/cust1/devices/' + 'b'.repeat(24)), { label: 'x' }));
  });
  it('each person reads only their own bell', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'notifications'), where('uid', '==', 'cust1'))));
    await assertFails(getDocs(query(collection(ctx.customer('cust2'), 'notifications'), where('uid', '==', 'cust1'))));
    await assertSucceeds(getDocs(query(collection(ctx.seller(), 'notifications'), where('audience', '==', 'STORE'), where('vendorId', '==', 'V1'))));
    await assertSucceeds(getDocs(query(collection(ctx.staff(['S1']), 'notifications'), where('audience', '==', 'STORE'), where('vendorId', '==', 'V1'), where('storeId', '==', 'S1'))));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'notifications/n2')));
    await assertSucceeds(getDocs(query(collection(compliance(), 'notifications'), where('audience', '==', 'ROLE'), where('role', '==', 'compliance'))));
    await assertFails(getDoc(doc(ctx.rider(), 'notifications/n3')));
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'notifications'), where('audience', '==', 'VENDOR'))));
    await assertFails(getDoc(doc(ctx.anon(), 'notifications/n4')));
  });
  it('ratings: the store and the customer who wrote it', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.staff(['S1']), 'ratings'), where('vendorId', '==', 'V1'), where('storeId', '==', 'S1'))));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'ratings/o1')));
    await assertSucceeds(getDoc(doc(ctx.customer(), 'ratings/o1')));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'ratings/o1')));
  });
  it('devices and push tokens stay private; the owner sees sign-ins but not other audit rows', async () => {
    await assertSucceeds(getDocs(collection(ctx.customer(), 'users/cust1/devices')));
    await assertFails(getDocs(collection(ctx.customer('cust2'), 'users/cust1/devices')));
    await assertFails(getDoc(doc(ctx.customer(), 'push_tokens/t1')));
    await assertFails(getDoc(doc(ctx.superAdmin(), 'push_tokens/t1')));
    // PIN hashes, device secrets and email-link codes: server only, even for the person and the super admin.
    for (const path of ['auth_pins/cust1', 'auth_devices/cust1_' + 'a'.repeat(24), 'auth_codes/abc']) {
      await assertFails(getDoc(doc(ctx.customer(), path)));
      await assertFails(getDoc(doc(ctx.superAdmin(), path)));
      await assertFails(setDoc(doc(ctx.customer(), path), { fails: 0 }));
    }
    await assertSucceeds(getDocs(query(collection(ctx.seller(), 'audit_logs'), where('action', '==', 'auth.login'), where('vendorId', '==', 'V1'))));
    await assertFails(getDoc(doc(ctx.seller(), 'audit_logs/l2')));
    await assertFails(getDoc(doc(ctx.staff(['S1']), 'audit_logs/l1')));
  });
});

describe('Returns · refunds and credit notes', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'returns/r1'), { vendorId: 'V1', storeId: 'S1', orderId: 'o1', customerUid: 'cust1', status: 'REQUESTED', refund: 5000 });
      await setDoc(doc(db, 'credit_notes/c1'), { vendorId: 'V1', storeId: 'S1', orderId: 'o1', customerUid: 'cust1', grandTotal: 5000 });
    });
  });
  it('the customer and the store read them; others do not', async () => {
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'returns'), where('customerUid', '==', 'cust1'))));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'returns/r1')));
    await assertSucceeds(getDocs(query(collection(ctx.staff(['S1']), 'returns'), where('vendorId', '==', 'V1'), where('storeId', '==', 'S1'))));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'returns/r1')));
    await assertFails(getDoc(doc(ctx.seller('V2'), 'credit_notes/c1')));
    await assertSucceeds(getDoc(doc(ctx.seller(), 'credit_notes/c1')));
    await assertSucceeds(getDoc(doc(ctx.customer(), 'credit_notes/c1')));
    await assertFails(getDoc(doc(ctx.rider(), 'credit_notes/c1')));
  });
  it('nobody approves a return or writes a credit note from a client', async () => {
    await assertFails(updateDoc(doc(ctx.seller(), 'returns/r1'), { status: 'APPROVED' }));
    await assertFails(setDoc(doc(ctx.customer(), 'returns/r2'), { vendorId: 'V1', storeId: 'S1', customerUid: 'cust1', refund: 999999 }));
    await assertFails(setDoc(doc(ctx.seller(), 'credit_notes/c2'), { vendorId: 'V1', grandTotal: 1 }));
  });
});

describe('Stage 3 · wishlist, alerts, rewards, repeat orders', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'rewards/earn_o1'), { uid: 'cust1', kind: 'EARN', points: 5 });
      await setDoc(doc(db, 'repeat_orders/rp1'), { uid: 'cust1', active: true, nextRunMs: 1 });
      await setDoc(doc(db, 'referral_codes/PANABCDE'), { uid: 'cust1' });
      await setDoc(doc(db, 'users/cust1'), { uid: 'cust1', loyaltyPoints: 5, walletBalance: 0, displayName: 'P', addresses: [] });
    });
  });
  it('customers keep their own wishlist and alerts, nobody else', async () => {
    await assertSucceeds(setDoc(doc(ctx.customer(), 'users/cust1/wishlist/P1'), { productId: 'P1', addedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.customer(), 'users/cust1/wishlist/P2'), { productId: 'P1', addedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.customer('cust2'), 'users/cust1/wishlist/P3'), { productId: 'P3', addedAt: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(ctx.customer(), 'users/cust1/wishlist')));
    await assertSucceeds(deleteDoc(doc(ctx.customer(), 'users/cust1/wishlist/P1')));
    await assertSucceeds(setDoc(doc(ctx.customer(), 'stock_alerts/cust1_S1_P1'), { uid: 'cust1', storeId: 'S1', productId: 'P1', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.customer(), 'stock_alerts/cust2_S1_P1'), { uid: 'cust2', storeId: 'S1', productId: 'P1', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(ctx.customer(), 'stock_alerts/x'), { uid: 'cust1', storeId: 'S1', productId: 'P1', createdAt: serverTimestamp() }));
    await assertSucceeds(getDocs(query(collection(ctx.customer(), 'stock_alerts'), where('uid', '==', 'cust1'), where('storeId', '==', 'S1'))));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'stock_alerts/cust1_S1_P1')));
  });
  it('points, referral codes and repeat orders are read-only and private', async () => {
    await assertSucceeds(getDoc(doc(ctx.customer(), 'rewards/earn_o1')));
    await assertFails(getDoc(doc(ctx.customer('cust2'), 'rewards/earn_o1')));
    await assertFails(setDoc(doc(ctx.customer(), 'rewards/x'), { uid: 'cust1', kind: 'EARN', points: 9999 }));
    await assertSucceeds(getDoc(doc(ctx.customer(), 'repeat_orders/rp1')));
    await assertFails(updateDoc(doc(ctx.customer(), 'repeat_orders/rp1'), { nextRunMs: 0 }));
    await assertFails(getDoc(doc(ctx.customer(), 'referral_codes/PANABCDE')));
    await assertFails(updateDoc(doc(ctx.customer(), 'users/cust1'), { loyaltyPoints: 9999, updatedAt: serverTimestamp() }));
  });
});

describe('Stage 5 · the shop books', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, 'suppliers/sup1'), { vendorId: 'V1', name: 'Jain', billsTotal: 0, paidTotal: 0 });
      await setDoc(doc(db, 'purchase_orders/po1'), { vendorId: 'V1', storeId: 'S1', status: 'SENT' });
      await setDoc(doc(db, 'supplier_bills/b1'), { vendorId: 'V1', supplierId: 'sup1', amount: 100 });
      await setDoc(doc(db, 'expenses/e1'), { vendorId: 'V1', amount: 100 });
    });
  });
  it('only the owner reads money; staff see their store POs; nobody writes from a client', async () => {
    await assertSucceeds(getDoc(doc(ctx.seller(), 'suppliers/sup1')));
    await assertFails(getDoc(doc(ctx.seller('V2'), 'suppliers/sup1')));
    await assertFails(getDoc(doc(ctx.staff(['S1']), 'suppliers/sup1')));
    await assertFails(getDoc(doc(ctx.staff(['S1']), 'expenses/e1')));
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'purchase_orders/po1')));
    await assertFails(getDoc(doc(ctx.staff(['S2']), 'purchase_orders/po1')));
    await assertFails(getDoc(doc(ctx.customer(), 'supplier_bills/b1')));
    await assertFails(updateDoc(doc(ctx.seller(), 'suppliers/sup1'), { paidTotal: 99999 }));
    await assertFails(setDoc(doc(ctx.seller(), 'expenses/e2'), { vendorId: 'V1', amount: 1 }));
    await assertFails(updateDoc(doc(ctx.staff(['S1']), 'purchase_orders/po1'), { status: 'RECEIVED' }));
  });
});

describe('Stage 6 · attendance + offline bill refs', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'attendance/a1'), { uid: 'staff1', vendorId: 'V1', storeId: 'S1', inMs: 1, outMs: null });
      await setDoc(doc(c.firestore(), 'sale_refs/V1_off-x'), { vendorId: 'V1' });
    });
  });
  it('own entries and the owner only; nobody writes or reads bill refs', async () => {
    await assertSucceeds(getDoc(doc(ctx.staff(['S1']), 'attendance/a1')));
    await assertFails(getDoc(doc(ctx.staff(['S1'], 'staff2'), 'attendance/a1')));
    await assertSucceeds(getDoc(doc(ctx.seller(), 'attendance/a1')));
    await assertFails(getDoc(doc(ctx.seller('V2'), 'attendance/a1')));
    await assertFails(updateDoc(doc(ctx.staff(['S1']), 'attendance/a1'), { inMs: 0 }));
    await assertFails(getDoc(doc(ctx.seller(), 'sale_refs/V1_off-x')));
  });
});
