import { describe, expect, it } from 'vitest';
import {
  buildGstr1Json,
  buyAgainList,
  computeInvoice,
  gstReturnPeriod,
  istDayStart,
  khataAccountId,
  khataAge,
  khataReminderText,
  KhataError,
  khataTotals,
  monthCompare,
  normalisePhone,
  planKhataCharge,
  planKhataPayment,
  salesByDay,
  shelfPrice,
  summarizeGstr1,
  topItems,
  validateKhataAccount,
  whatsappLink,
} from '../src/index.js';

describe('khata', () => {
  it('normalises Indian mobile numbers', () => {
    expect(normalisePhone('98765 43210')).toBe('+919876543210');
    expect(normalisePhone('+91-98765-43210')).toBe('+919876543210');
    expect(normalisePhone('09876543210')).toBe('+919876543210');
    expect(() => normalisePhone('12345')).toThrow(KhataError);
    expect(() => normalisePhone('5876543210')).toThrow(/10-digit/);
    expect(khataAccountId('V1', '9876543210')).toBe('V1_9876543210');
  });

  it('validates accounts', () => {
    expect(validateKhataAccount({ name: '  Sharma   ji ', phone: '9876543210', creditLimit: 500000 })).toEqual({ name: 'Sharma ji', phone: '+919876543210', creditLimit: 500000, note: null });
    expect(() => validateKhataAccount({ name: 'A', phone: '9876543210', creditLimit: 0 })).toThrow(/name/);
    expect(() => validateKhataAccount({ name: 'Ram', phone: '9876543210', creditLimit: -1 })).toThrow(/limit/);
  });

  it('charges up to the limit and refuses beyond it', () => {
    const acc = { name: 'Ram', vendorId: 'V1', balance: 40000, creditLimit: 50000 };
    expect(planKhataCharge(acc, 10000, 'V1')).toEqual({ amount: 10000, balanceAfter: 50000 });
    expect(() => planKhataCharge(acc, 10001, 'V1')).toThrow(/₹100.00 is left/);
    expect(() => planKhataCharge(acc, 100, 'V2')).toThrow(/another shop/);
    expect(planKhataCharge({ ...acc, creditLimit: 0 }, 9_000_000, 'V1').balanceAfter).toBe(9_040_000);
  });

  it('takes payments but never more than due', () => {
    expect(planKhataPayment({ balance: 30000 }, 30000, 'UPI')).toEqual({ amount: -30000, balanceAfter: 0, method: 'UPI' });
    expect(() => planKhataPayment({ balance: 30000 }, 30001, 'CASH')).toThrow(/Only ₹300.00 is due/);
    expect(() => planKhataPayment({ balance: 30000 }, 100, 'CARD')).toThrow(KhataError);
  });

  it('reminder, WhatsApp link, age and totals', () => {
    const t = khataReminderText({ name: 'Sunita', balance: 125050 }, 'Pansari Express');
    expect(t).toContain('₹1,250.50');
    expect(t).toContain('Sunita');
    expect(whatsappLink('+919876543210', 'a b')).toBe('https://wa.me/919876543210?text=a%20b');
    expect(khataAge({ balance: 100, lastEntryMs: 0 }, 5 * 86_400_000)).toBeNull();
    expect(khataAge({ balance: 100, lastEntryMs: 1 }, 5 * 86_400_000 + 2)).toBe(5);
    expect(khataTotals([{ balance: 100 }, { balance: 0 }, { balance: 50 }])).toEqual({ customers: 3, withDue: 2, totalDue: 150 });
  });
});

describe('insights', () => {
  const now = Date.UTC(2026, 11, 9, 8, 0); // 9 Dec 2026, 13:30 IST
  it('groups sales by IST day', () => {
    const days = salesByDay(
      [
        { issuedMs: now, grandTotal: 100 },
        { issuedMs: istDayStart(now) - 1, grandTotal: 50 }, // yesterday 23:59 IST
        { issuedMs: now - 10 * 86_400_000, grandTotal: 999 },
      ],
      now,
    );
    expect(days).toHaveLength(7);
    expect(days[6]).toMatchObject({ total: 100, bills: 1 });
    expect(days[5]).toMatchObject({ total: 50, bills: 1 });
    expect(days.reduce((s, d) => s + d.total, 0)).toBe(150);
  });

  it('ranks top items by value', () => {
    const top = topItems([
      { lines: [{ productId: 'a', name: 'A', qty: 1, total: 100 }, { productId: 'b', name: 'B', qty: 5, total: 50 }] },
      { lines: [{ productId: 'b', name: 'B', qty: 1, total: 60 }] },
    ]);
    expect(top.map((t) => t.productId)).toEqual(['b', 'a']);
    expect(top[0]).toMatchObject({ qty: 6, value: 110 });
  });

  it('compares month to date with last month', () => {
    const r = monthCompare(
      [
        { issuedMs: now, grandTotal: 300 },
        { issuedMs: Date.UTC(2026, 10, 5), grandTotal: 200 }, // 5 Nov: inside last month's first 9 days
        { issuedMs: Date.UTC(2026, 10, 20), grandTotal: 999 }, // 20 Nov: after the same day — ignored
      ],
      now,
    );
    expect(r).toMatchObject({ mtd: 300, lastMtd: 200, changePct: 50 });
  });

  it('builds a buy-again list from received orders', () => {
    const list = buyAgainList([
      { status: 'DELIVERED', createdMs: 1, lines: [{ productId: 'atta', qty: 1 }] },
      { status: 'CANCELLED', createdMs: 3, lines: [{ productId: 'kaju', qty: 1 }] },
      { status: 'DELIVERED', createdMs: 2, lines: [{ productId: 'chai', qty: 2 }, { productId: 'atta', qty: 2 }] },
    ]);
    expect(list.map((x) => x.productId)).toEqual(['atta', 'chai']); // same day: bought more often first
    expect(list.find((x) => x.productId === 'atta')).toMatchObject({ times: 2, lastQty: 2 });
  });
});

describe('GSTR-1 JSON', () => {
  const comp = (seller: string, buyer: string) =>
    computeInvoice([{ productId: 'p', name: 'Badam', hsnCode: '08021200', qty: 2, unit: 'NOS', unitPrice: 56000, taxType: 'INCLUSIVE', gstSlab: 12 }], { sellerStateCode: seller, placeOfSupplyStateCode: buyer, buyerGstin: null, kind: 'B2C' } as never);
  it('exports B2CS, HSN and documents in offline-tool shape', () => {
    const ms = Date.UTC(2026, 11, 3, 6);
    const s = summarizeGstr1([{ invoiceNo: 'PX/26-27/000001', issuedMs: ms, kind: 'B2C', buyerGstin: null, placeOfSupplyStateCode: '08', computation: comp('08', '08') }], { fromMs: ms - 1, toMs: ms + 1, b2clThreshold: 10_000_000 });
    const j = buildGstr1Json(s, { gstin: '08ABCDE1234F1Z5', fp: gstReturnPeriod(ms) }) as Record<string, any>;
    expect(j.fp).toBe('122026');
    expect(j.b2b).toBeUndefined();
    expect(j.b2cs[0]).toMatchObject({ sply_ty: 'INTRA', pos: '08', typ: 'OE', rt: 12 });
    expect(j.b2cs[0].txval + j.b2cs[0].camt + j.b2cs[0].samt).toBeCloseTo(1120, 1);
    expect(j.hsn.hsn_b2c[0]).toMatchObject({ hsn_sc: '08021200', qty: 2, rt: 12 });
    expect(j.doc_issue.doc_det[0].docs[0]).toMatchObject({ from: 'PX/26-27/000001', totnum: 1, net_issue: 1 });
  });
});

describe('shelf price (what the customer is shown)', () => {
  it('adds GST to exclusive prices exactly like the invoice does', () => {
    expect(shelfPrice(24500, 'EXCLUSIVE', 5)).toBe(25726);
    expect(shelfPrice(24500, 'INCLUSIVE', 5)).toBe(24500);
    expect(shelfPrice(0, 'EXCLUSIVE', 18)).toBe(0);
    const inv = computeInvoice([{ productId: 'a', name: 'Atta', hsnCode: '1101', qty: 1, unit: 'PAC', unitPrice: 24500, taxType: 'EXCLUSIVE', gstSlab: 5 }], { sellerStateCode: '08', placeOfSupplyStateCode: '08' } as never);
    expect(inv.totals.grandTotal + 0).toBeGreaterThan(0);
    expect(inv.lines[0]!.total).toBe(shelfPrice(24500, 'EXCLUSIVE', 5));
  });
});
