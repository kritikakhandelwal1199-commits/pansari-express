import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { buildXlsx, computeInvoice, computePnl, crc32, ewayBillJson, planPoReceive, poMessage, poNumber, supplierBalance, tallyXml, validatePoLines, validateSupplier } from '../src/index.js';

describe('stage 5 — purchases, payables, P&L, exports', () => {
  it('suppliers, PO numbers and part / full receiving', () => {
    expect(validateSupplier({ name: 'Jain Dry Fruits', gstin: '27aapfu0939f1zv' }).stateCode).toBe('27');
    expect(() => validateSupplier({ name: 'Jain Dry Fruits', gstin: '27AAPFU0939F1ZA' })).toThrow(/GSTIN/);
    expect(() => validateSupplier({ name: 'X' })).toThrow(/name/);
    expect(poNumber('26-27', 7)).toBe('PO/26-27/0007');
    const lines = validatePoLines([{ productId: 'kaju', name: 'Kaju', qty: 10, rate: 40_000 }, { productId: 'badam', name: 'Badam', qty: 5, rate: 35_000 }]);
    expect(poMessage({ poNo: 'PO/26-27/0007', lines }, 'Pansari')).toMatch(/Total ₹5750.00/);
    const part = planPoReceive({ status: 'SENT', lines }, [{ productId: 'kaju', qty: 6, batchNumber: 'K1', mrp: 52_000 }]);
    expect(part.status).toBe('PARTIAL');
    expect(part.billAmount).toBe(240_000);
    expect(() => planPoReceive({ status: 'PARTIAL', lines: part.lines }, [{ productId: 'kaju', qty: 5, batchNumber: 'K2', mrp: 52_000 }])).toThrow(/only 4 still due/);
    const full = planPoReceive({ status: 'PARTIAL', lines: part.lines }, [{ productId: 'kaju', qty: 4, batchNumber: 'K2', mrp: 52_000 }, { productId: 'badam', qty: 5, batchNumber: 'B1', mrp: 45_000, rate: 34_000 }]);
    expect(full.status).toBe('RECEIVED');
    expect(full.billAmount).toBe(4 * 40_000 + 5 * 34_000);
    expect(() => planPoReceive({ status: 'RECEIVED', lines: full.lines }, [{ productId: 'kaju', qty: 1, batchNumber: 'x', mrp: 1 }])).toThrow(/received/);
    expect(supplierBalance(10_000, [{ amount: 240_000 }], [{ amount: 100_000 }])).toBe(150_000);
  });

  it('profit and loss: sales − returns − cost of goods − expenses (ex-GST)', () => {
    const r = computePnl({
      documents: [{ taxable: 100_000, tax: 5_000 }, { taxable: 50_000, tax: 2_500 }, { taxable: 10_000, tax: 500, creditNote: true }],
      movements: [
        { movement: 'POS_WALKIN_SALE', qtyDelta: -2, purchasePrice: 31_500, gstSlab: 5 }, // ex-GST 30,000 each
        { movement: 'ONLINE_SALE', qtyDelta: -1, purchasePrice: 21_000, gstSlab: 5 },
        { movement: 'ORDER_CANCEL_RESTOCK', qtyDelta: 1, purchasePrice: 21_000, gstSlab: 5 },
        { movement: 'INWARD_PO', qtyDelta: 50, purchasePrice: 1, gstSlab: 0 },
      ],
      expenses: [{ category: 'RENT', amount: 20_000 }, { category: 'ELECTRICITY', amount: 5_900, gstAmount: 900 }],
    });
    expect(r.netSales).toBe(140_000);
    expect(r.cogs).toBe(60_000);
    expect(r.grossProfit).toBe(80_000);
    expect(r.expenses).toBe(25_000);
    expect(r.netProfit).toBe(55_000);
    expect(r.grossMarginPct).toBe(57.1);
    expect(r.expensesByCategory[0]).toEqual({ category: 'RENT', amount: 20_000 });
  });

  it('builds a real .xlsx (zip with valid CRCs) and a balanced Tally file', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const x = buildXlsx([{ name: 'Sales register', rows: [['Invoice', 'Total ₹'], ['PX/26-27/000001', 195.5], ['<&>', null]] }, { name: 'Sales register', rows: [['a']] }]);
    expect(x[0]).toBe(0x50);
    expect(x[1]).toBe(0x4b);
    writeFileSync('/tmp/stage5-test.xlsx', x);
    const xml = tallyXml('Pansari & Co', {
      sales: [{ number: 'PX/1', dateMs: Date.UTC(2026, 11, 10), party: null, partyGstin: null, taxable: 18_571, cgst: 464, sgst: 464, igst: 0, roundOff: 1, grandTotal: 19_500 }],
      purchases: [{ number: 'JD-77', dateMs: Date.UTC(2026, 11, 9), supplier: 'Jain Dry Fruits', supplierGstin: null, amount: 105_000, tax: 5_000, interState: false }],
      payments: [{ number: 'PAY-1', dateMs: Date.UTC(2026, 11, 10), supplier: 'Jain Dry Fruits', amount: 50_000, method: 'UPI' }],
    });
    expect(xml).toMatch(/<SVCURRENTCOMPANY>Pansari &amp; Co<\/SVCURRENTCOMPANY>/);
    expect(xml).toMatch(/<DATE>20261210<\/DATE>/);
    for (const v of xml.split('<VOUCHER ').slice(1)) {
      const sum = [...v.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((a, m) => a + Math.round(Number(m[1]) * 100), 0);
      expect(sum).toBe(0);
    }
  });

  it('fills the NIC e-way bill JSON from a GST invoice (goods only)', () => {
    const comp = computeInvoice(
      [
        { productId: 'kaju', name: 'Kaju W320 500 g', hsnCode: '08013220', qty: 120, unit: 'PAC', unitPrice: 46_800, taxType: 'INCLUSIVE', gstSlab: 5 },
        { productId: 'del', name: 'Delivery', hsnCode: '996813', qty: 1, unit: 'NOS', unitPrice: 2_500, taxType: 'INCLUSIVE', gstSlab: 18 },
      ],
      { sellerStateCode: '08', placeOfSupplyStateCode: '08', buyerGstin: '08AAPFU0939F1ZV' },
    );
    const j = ewayBillJson(
      { invoiceNo: 'PX/26-27/000042', issuedMs: Date.UTC(2026, 11, 10, 6), computation: comp },
      { gstin: '08ABCDE1234F1Z5', name: 'Pansari Express', address: 'Johari Bazaar, Jaipur 302003', stateCode: '08' },
      { gstin: '08AAPFU0939F1ZV', name: 'Sharma Traders', address: '12 MI Road, Jaipur 302001', stateCode: '08' },
      { distanceKm: 6, vehicleNo: 'rj14 ck 4821' },
    );
    const b = j.billLists[0]!;
    expect(b.docDate).toBe('10/12/2026');
    expect(b.fromPincode).toBe(302003);
    expect(b.toPincode).toBe(302001);
    expect(b.vehicleNo).toBe('RJ14CK4821');
    expect(b.itemList).toHaveLength(1);
    expect(b.itemList[0]!.hsnCode).toBe(8013220);
    expect(b.cgstValue + b.sgstValue).toBeGreaterThan(0);
    expect(() => ewayBillJson({ invoiceNo: 'x', issuedMs: 0, computation: comp }, { gstin: null, name: 'a', address: 'no pin', stateCode: '08' }, { gstin: null, name: 'b', address: 'x 302001', stateCode: '08' }, { distanceKm: 5, vehicleNo: 'RJ14CK4821' })).toThrow(/pincode/);
  });
});
