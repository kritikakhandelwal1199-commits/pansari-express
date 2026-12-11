/**
 * E-way bill — JSON for the NIC portal's bulk upload (ewaybillgst.gov.in → e-Waybill → Generate Bulk),
 * schema version 1.0.0621. One bill per invoice. Needed when goods worth more than ₹50,000 move by road
 * (Rajasthan: intra-state too, with exemptions); the portal checks the rules — this file only fills the form.
 */
import type { InvoiceComputation } from './engine.js';

export const EWAY_THRESHOLD = 50_000_00; // paise
export const EWAY_VERSION = '1.0.0621';

export interface EwayTransport {
  /** Approximate road distance in km (portal checks against the pincodes). */
  distanceKm: number;
  vehicleNo: string;
  /** 1 road (default), 2 rail, 3 air, 4 ship. */
  mode?: 1 | 2 | 3 | 4;
  transporterId?: string | null;
  transporterName?: string | null;
}

export interface EwayParty {
  gstin: string | null;
  name: string;
  address: string;
  stateCode: string;
}

const pin = (address: string) => Number(/\b(\d{6})\b/.exec(address)?.[1] ?? 0);
const place = (address: string) => (address.split(',').map((s) => s.trim()).filter(Boolean).slice(-1)[0] ?? '').replace(/\b\d{6}\b/, '').trim().slice(0, 50) || 'Jaipur';
const r2 = (p: number) => Math.round(p) / 100;
const UQC_EWAY: Record<string, string> = { NOS: 'NOS', PCS: 'PCS', KGS: 'KGS', GMS: 'GMS', LTR: 'LTR', MLT: 'MLT', PAC: 'PAC', BOX: 'BOX', BTL: 'BTL', DOZ: 'DOZ', MTR: 'MTR', SET: 'SET' };

export function ewayDate(ms: number): string {
  const d = new Date(ms + 330 * 60_000);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export function validateVehicleNo(v: string): string {
  const s = v.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(s) && !/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(s)) throw new Error('Enter the vehicle number like RJ14CK4821');
  return s;
}

export function ewayBillJson(inv: { invoiceNo: string; issuedMs: number; computation: InvoiceComputation }, seller: EwayParty, buyer: EwayParty, t: EwayTransport) {
  const c = inv.computation;
  if (!Number.isInteger(t.distanceKm) || t.distanceKm < 0 || t.distanceKm > 4000) throw new Error('Enter the distance in km (0–4000)');
  const vehicleNo = validateVehicleNo(t.vehicleNo);
  const fromPin = pin(seller.address);
  const toPin = pin(buyer.address);
  if (!fromPin) throw new Error("The shop's address needs a 6-digit pincode");
  if (!toPin) throw new Error("The buyer's address needs a 6-digit pincode");
  const goods = c.lines.filter((l) => !/^99/.test(l.hsnCode)); // services (delivery SAC 9968) are not goods
  const tot = goods.reduce((a, l) => ({ taxable: a.taxable + l.taxable, cgst: a.cgst + l.cgst, sgst: a.sgst + l.sgst, igst: a.igst + l.igst, cess: a.cess + l.cess }), { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 });
  return {
    version: EWAY_VERSION,
    billLists: [
      {
        userGstin: seller.gstin,
        supplyType: 'O',
        subSupplyType: 1,
        subSupplyDesc: '',
        docType: 'INV',
        docNo: inv.invoiceNo,
        docDate: ewayDate(inv.issuedMs),
        fromGstin: seller.gstin,
        fromTrdName: seller.name.slice(0, 100),
        fromAddr1: seller.address.slice(0, 120),
        fromAddr2: '',
        fromPlace: place(seller.address),
        fromPincode: fromPin,
        fromStateCode: Number(seller.stateCode),
        actFromStateCode: Number(seller.stateCode),
        toGstin: buyer.gstin || 'URP',
        toTrdName: buyer.name.slice(0, 100),
        toAddr1: buyer.address.slice(0, 120),
        toAddr2: '',
        toPlace: place(buyer.address),
        toPincode: toPin,
        toStateCode: Number(buyer.stateCode),
        actToStateCode: Number(buyer.stateCode),
        transactionType: 1,
        dispatchFromGSTIN: '',
        dispatchFromTradeName: '',
        shipToGSTIN: '',
        shipToTradeName: '',
        otherValue: r2(c.totals.roundOff),
        totalValue: r2(tot.taxable),
        cgstValue: r2(tot.cgst),
        sgstValue: r2(tot.sgst),
        igstValue: r2(tot.igst),
        cessValue: r2(tot.cess),
        cessNonAdvolValue: 0,
        totInvValue: r2(c.totals.grandTotal),
        transMode: String(t.mode ?? 1),
        transDistance: String(t.distanceKm),
        transporterName: t.transporterName ?? '',
        transporterId: t.transporterId ?? '',
        transDocNo: '',
        transDocDate: '',
        vehicleNo,
        vehicleType: 'R',
        itemList: goods.map((l, i) => ({
          itemNo: i + 1,
          productName: l.name.slice(0, 100),
          productDesc: l.name.slice(0, 100),
          hsnCode: Number(l.hsnCode),
          quantity: l.qty,
          qtyUnit: UQC_EWAY[l.unit] ?? 'OTH',
          taxableAmount: r2(l.taxable),
          sgstRate: l.sgstRate,
          cgstRate: l.cgstRate,
          igstRate: l.igstRate,
          cessRate: l.cessRate ?? 0,
          cessNonadvol: 0,
        })),
      },
    ],
  };
}
