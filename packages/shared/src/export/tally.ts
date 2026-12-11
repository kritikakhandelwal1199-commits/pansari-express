/**
 * Tally Prime / ERP 9 import file (XML "Import Data" → Vouchers) for sales, credit notes, purchases and
 * supplier payments. Ledger names are the usual defaults; the accountant can rename them in one place
 * (TALLY_LEDGERS) or map them while importing. Amounts follow Tally's sign rule: debit negative, credit positive.
 */
export const TALLY_LEDGERS = {
  sales: 'Sales Account',
  salesReturn: 'Sales Returns',
  purchase: 'Purchase Account',
  cash: 'Cash',
  bank: 'Bank Account',
  cgstOut: 'Output CGST',
  sgstOut: 'Output SGST',
  igstOut: 'Output IGST',
  cgstIn: 'Input CGST',
  sgstIn: 'Input SGST',
  igstIn: 'Input IGST',
  roundOff: 'Round Off',
  walkIn: 'Cash',
};

export interface TallySale {
  number: string;
  dateMs: number;
  /** Party: buyer name (B2B) or Cash for counter sales. */
  party: string | null;
  partyGstin: string | null;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
  creditNote?: boolean;
  narration?: string;
}
export interface TallyPurchase {
  number: string;
  dateMs: number;
  supplier: string;
  supplierGstin: string | null;
  amount: number;
  /** GST inside the amount; split CGST/SGST unless inter-state. */
  tax: number;
  interState: boolean;
  narration?: string;
}
export interface TallyPayment {
  number: string;
  dateMs: number;
  supplier: string;
  amount: number;
  method: 'CASH' | 'UPI' | 'BANK' | 'CHEQUE';
  narration?: string;
}

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amt = (paise: number) => (paise / 100).toFixed(2);
function tallyDate(ms: number): string {
  const d = new Date(ms + 330 * 60_000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
const entry = (ledger: string, signed: number) =>
  `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${signed < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${amt(signed)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;

function voucher(type: string, number: string, dateMs: number, party: string, narration: string | undefined, lines: [string, number][], gstin?: string | null): string {
  const kept = lines.filter(([, v]) => v !== 0);
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${type}" ACTION="Create"><DATE>${tallyDate(dateMs)}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${x(number)}</VOUCHERNUMBER><PARTYLEDGERNAME>${x(party)}</PARTYLEDGERNAME>${gstin ? `<PARTYGSTIN>${x(gstin)}</PARTYGSTIN>` : ''}<NARRATION>${x(narration ?? '')}</NARRATION>${kept.map(([l, v]) => entry(l, v)).join('')}</VOUCHER></TALLYMESSAGE>`;
}

export function tallyXml(company: string, data: { sales?: TallySale[]; purchases?: TallyPurchase[]; payments?: TallyPayment[] }): string {
  const L = TALLY_LEDGERS;
  const v: string[] = [];
  for (const s of data.sales ?? []) {
    const party = s.party && s.partyGstin ? s.party : L.walkIn;
    const sign = s.creditNote ? -1 : 1; // credit note reverses the sale
    // Sales: party Dr (negative), sales + taxes Cr (positive); round off either side.
    v.push(
      voucher(
        s.creditNote ? 'Credit Note' : 'Sales',
        s.number,
        s.dateMs,
        party,
        s.narration,
        [
          [party, -sign * s.grandTotal],
          [s.creditNote ? L.salesReturn : L.sales, sign * s.taxable],
          [L.cgstOut, sign * s.cgst],
          [L.sgstOut, sign * s.sgst],
          [L.igstOut, sign * s.igst],
          [L.roundOff, sign * s.roundOff],
        ],
        s.partyGstin,
      ),
    );
  }
  for (const p of data.purchases ?? []) {
    const taxable = p.amount - p.tax;
    const half = Math.floor(p.tax / 2);
    v.push(
      voucher('Purchase', p.number, p.dateMs, p.supplier, p.narration, [
        [p.supplier, p.amount],
        [L.purchase, -taxable],
        ...(p.interState ? ([[L.igstIn, -p.tax]] as [string, number][]) : ([[L.cgstIn, -half], [L.sgstIn, -(p.tax - half)]] as [string, number][])),
      ], p.supplierGstin),
    );
  }
  for (const p of data.payments ?? []) {
    v.push(voucher('Payment', p.number, p.dateMs, p.supplier, p.narration, [[p.supplier, -p.amount], [p.method === 'CASH' ? L.cash : L.bank, p.amount]]));
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${x(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>${v.join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}
