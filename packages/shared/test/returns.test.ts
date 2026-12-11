import { describe, expect, it } from 'vitest';
import { computeInvoice } from '../src/gst/engine.js';
import { creditNoteComputation, planReturnRequest, planReturnRestock, returnedQty, ReturnError, creditNotePrefix } from '../src/ops/returns.js';
import { summarizeGstr1 } from '../src/gst/gstr1.js';
import { formatInvoiceNo } from '../src/gst/invoiceNumber.js';

const comp = computeInvoice(
  [
    { productId: 'kaju', name: 'Kaju 500 g', hsnCode: '0801', qty: 2, unit: 'NOS', unitPrice: 52000, taxType: 'INCLUSIVE', gstSlab: 5, discount: 4000 },
    { productId: 'kapur', name: 'Kapur 50 g', hsnCode: '2906', qty: 1, unit: 'NOS', unitPrice: 8500, taxType: 'INCLUSIVE', gstSlab: 18 },
  ],
  { sellerStateCode: '08', placeOfSupplyStateCode: '08' },
);
const delivered = [{ status: 'PLACED', at: 0 }, { status: 'DELIVERED', at: 1_000 }];

describe('returns', () => {
  it('prices a partial return from what was billed', () => {
    const r = planReturnRequest({ status: 'DELIVERED', history: delivered, computation: comp, previous: [], items: [{ productId: 'kaju', qty: 1, reason: 'DAMAGED' }], nowMs: 2_000 });
    const kaju = comp.lines.find((l) => l.productId === 'kaju')!;
    expect(r.refund).toBe(Math.round(kaju.total / 2));
    expect(r.lines[0]).toMatchObject({ name: 'Kaju 500 g', qty: 1, reason: 'DAMAGED' });
  });
  it('enforces the window, quantities and one open request', () => {
    const base = { status: 'DELIVERED', history: delivered, computation: comp, previous: [] as never[], items: [{ productId: 'kaju', qty: 1, reason: 'DAMAGED' as const }], nowMs: 2_000 };
    expect(() => planReturnRequest({ ...base, status: 'OUT_FOR_DELIVERY' })).toThrow(ReturnError);
    expect(() => planReturnRequest({ ...base, nowMs: 1_000 + 49 * 3600_000 })).toThrow(/48 hours/);
    expect(() => planReturnRequest({ ...base, items: [{ productId: 'kaju', qty: 3, reason: 'DAMAGED' }] })).toThrow(/at most 2/);
    const prev = [{ status: 'APPROVED' as const, items: [{ productId: 'kaju', qty: 2 }] }];
    expect(() => planReturnRequest({ ...base, previous: prev })).toThrow(/at most 0/);
    expect(() => planReturnRequest({ ...base, previous: [{ status: 'REQUESTED', items: [{ productId: 'kapur', qty: 1 }] }] })).toThrow(/earlier report/);
    expect(returnedQty([{ status: 'REJECTED', items: [{ productId: 'kaju', qty: 2 }] }])).toEqual({});
  });
  it('builds a credit note whose tax split matches the invoice', () => {
    const cn = creditNoteComputation(comp, [{ productId: 'kaju', qty: 2 }, { productId: 'kapur', qty: 1 }]);
    expect(cn.totals.taxable).toBe(comp.totals.taxable);
    expect(cn.totals.cgst + cn.totals.sgst).toBe(comp.totals.cgst + comp.totals.sgst);
    const half = creditNoteComputation(comp, [{ productId: 'kaju', qty: 1 }]);
    expect(half.lines).toHaveLength(1);
    expect(half.totals.grandTotal).toBe(half.lines[0]!.total);
    expect(formatInvoiceNo(creditNotePrefix('PX'), '2026-27', 1)).toBe('PXCN/26-27/00001');
  });
  it('restocks into the batches the units came from', () => {
    const p = planReturnRestock(
      [{ productId: 'kaju', batchAllocations: [{ batchId: 'b1', qty: 1 }, { batchId: 'b2', qty: 1 }] }],
      [{ productId: 'kaju', qty: 1 }],
      { nowMs: 0, batches: { kaju: [{ batchId: 'b1', batchNumber: 'A', mfgMs: null, expiryMs: null, receivedMs: 0, qty: 3, recalled: false, purchasePrice: 0, mrp: 0 }, { batchId: 'b2', batchNumber: 'B', mfgMs: null, expiryMs: null, receivedMs: 1, qty: 0, recalled: false, purchasePrice: 0, mrp: 0 }] }, reorderThreshold: {} },
    );
    expect(p.batchWrites).toEqual([{ productId: 'kaju', batchId: 'b2', qty: 1 }]);
    expect(p.ledger[0]).toMatchObject({ movement: 'CUSTOMER_RETURN', qtyDelta: 1, balanceAfter: 4 });
  });
  it('nets credit notes off GSTR-1', () => {
    const cn = creditNoteComputation(comp, [{ productId: 'kapur', qty: 1 }]);
    const s = summarizeGstr1(
      [
        { invoiceNo: 'PX/26-27/000001', issuedMs: 10, kind: 'B2C', buyerGstin: null, placeOfSupplyStateCode: '08', computation: comp },
        { invoiceNo: 'PXCN/26-27/00001', issuedMs: 20, kind: 'B2C', buyerGstin: null, placeOfSupplyStateCode: '08', computation: cn, creditNote: true },
      ],
      { fromMs: 0, toMs: 100, b2clThreshold: 25_000_000 },
    );
    expect(s.totals.taxable).toBe(comp.totals.taxable - cn.totals.taxable);
    expect(s.b2cs.find((r) => r.rate === 18)!.taxable).toBe(0);
    expect(s.documents.issued).toBe(1);
    expect(s.creditNotes).toMatchObject({ issued: 1, value: cn.totals.grandTotal });
    expect(s.totals.invoices).toBe(1);
  });
});
