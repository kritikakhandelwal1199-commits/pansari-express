/**
 * GSTR-1 JSON in the shape the GST portal's offline tool imports (b2b, b2cl, b2cs, hsn, doc_issue).
 * Built from summarizeGstr1(); amounts are rupees with 2 decimals, dates dd-mm-yyyy.
 * The CA should open it in the offline tool and check before uploading — portal schemas change.
 */
import type { Gstr1Summary } from './gstr1.js';

const r2 = (paise: number) => Math.round(paise) / 100;
const ddmmyyyy = (ms: number) => {
  const d = new Date(ms + 330 * 60_000); // IST
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};

/** Return period "MMYYYY" for a date (IST). */
export function gstReturnPeriod(ms: number): string {
  const d = new Date(ms + 330 * 60_000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`;
}

type Bucket = { taxable: number; igst: number; cgst: number; sgst: number; cess: number };
const itm = (rate: number, b: Bucket, i: number) => ({
  num: i + 1,
  itm_det: { rt: rate, txval: r2(b.taxable), iamt: r2(b.igst), camt: r2(b.cgst), samt: r2(b.sgst), csamt: r2(b.cess) },
});

export function buildGstr1Json(s: Gstr1Summary, opts: { gstin: string; fp: string }) {
  const b2bByCtin = new Map<string, { ctin: string; inv: unknown[] }>();
  for (const inv of s.b2b) {
    const row = b2bByCtin.get(inv.gstin) ?? { ctin: inv.gstin, inv: [] };
    row.inv.push({ inum: inv.invoiceNo, idt: ddmmyyyy(inv.issuedMs), val: r2(inv.invoiceValue), pos: inv.pos, rchrg: 'N', inv_typ: 'R', itms: inv.rates.map((r, i) => itm(r.rate, r, i)) });
    b2bByCtin.set(inv.gstin, row);
  }
  const b2clByPos = new Map<string, { pos: string; inv: unknown[] }>();
  for (const inv of s.b2cl) {
    const row = b2clByPos.get(inv.pos) ?? { pos: inv.pos, inv: [] };
    row.inv.push({ inum: inv.invoiceNo, idt: ddmmyyyy(inv.issuedMs), val: r2(inv.invoiceValue), itms: inv.rates.map((r, i) => itm(r.rate, r, i)) });
    b2clByPos.set(inv.pos, row);
  }
  const hsnRow = (h: Gstr1Summary['hsnB2B'][number], i: number) => ({
    num: i + 1,
    hsn_sc: h.hsnCode,
    uqc: 'NOS',
    qty: h.qty,
    rt: h.rate,
    txval: r2(h.taxable),
    iamt: r2(h.igst),
    camt: r2(h.cgst),
    samt: r2(h.sgst),
    csamt: r2(h.cess),
  });
  const out: Record<string, unknown> = { gstin: opts.gstin, fp: opts.fp, version: 'GST3.2', hash: 'hash' };
  if (b2bByCtin.size) out.b2b = [...b2bByCtin.values()];
  if (b2clByPos.size) out.b2cl = [...b2clByPos.values()];
  if (s.b2cs.length)
    out.b2cs = s.b2cs.map((r) => ({ sply_ty: r.supplyType === 'INTER_STATE' ? 'INTER' : 'INTRA', pos: r.pos, typ: 'OE', rt: r.rate, txval: r2(r.taxable), iamt: r2(r.igst), camt: r2(r.cgst), samt: r2(r.sgst), csamt: r2(r.cess) }));
  if (s.hsnB2B.length || s.hsnB2C.length) out.hsn = { hsn_b2b: s.hsnB2B.map(hsnRow), hsn_b2c: s.hsnB2C.map(hsnRow) };
  const docDet: unknown[] = [];
  if (s.documents.issued) docDet.push({ doc_num: 1, docs: [{ num: 1, from: s.documents.from, to: s.documents.to, totnum: s.documents.issued, cancel: s.documents.cancelled, net_issue: s.documents.issued - s.documents.cancelled }] });
  // doc_num 5 = credit notes
  if (s.creditNotes?.issued) docDet.push({ doc_num: 5, docs: [{ num: 1, from: s.creditNotes.from, to: s.creditNotes.to, totnum: s.creditNotes.issued, cancel: 0, net_issue: s.creditNotes.issued }] });
  if (docDet.length) out.doc_issue = { doc_det: docDet };
  return out;
}
