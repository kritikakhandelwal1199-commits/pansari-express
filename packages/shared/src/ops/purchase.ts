/**
 * Stage 5 — buying and the books:
 *   suppliers        who the shop buys from; balance = opening + bills − payments (what the shop owes)
 *   purchase orders  PO/26-27/0001 → sent to the supplier (WhatsApp text) → received in one go or in parts;
 *                    receiving adds FEFO batches (same as "Receive stock") and books the supplier's bill
 *   supplier bills   payables; payments reduce them (cash / UPI / bank / cheque)
 *   expenses         rent, salary, electricity … with optional GST paid
 *   profit and loss  sales (taxable value, less credit notes) − cost of goods sold (batch purchase price of
 *                    what left the shelf) − expenses = net profit; all ex-GST
 * Money is integer paise. Purchase prices are per unit as on the supplier's bill, GST included.
 */
import type { Paise } from '../money.js';
import { validateGstin } from '../gst/validators.js';

export class PurchaseError extends Error {
  constructor(
    public code: 'BAD_SUPPLIER' | 'BAD_LINE' | 'BAD_AMOUNT' | 'PO_CLOSED' | 'OVER_RECEIVE' | 'BAD_EXPENSE' | 'EMPTY',
    message: string,
  ) {
    super(message);
    this.name = 'PurchaseError';
  }
}

/* ---------------- suppliers ---------------- */
export interface SupplierInput {
  supplierId?: string;
  name: string;
  phone?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  address?: string | null;
  /** What the shop already owed this supplier when it was added (paise). */
  openingBalance?: Paise;
}

export function validateSupplier(i: SupplierInput): { name: string; phone: string | null; gstin: string | null; stateCode: string; address: string | null; openingBalance: Paise } {
  const name = (i.name ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new PurchaseError('BAD_SUPPLIER', 'Enter the supplier name');
  const phone = (i.phone ?? '').replace(/[^\d+]/g, '') || null;
  if (phone && !/^(\+91)?[6-9]\d{9}$/.test(phone)) throw new PurchaseError('BAD_SUPPLIER', 'Enter a 10-digit mobile number');
  const gstin = (i.gstin ?? '').trim().toUpperCase() || null;
  if (gstin && !validateGstin(gstin).valid) throw new PurchaseError('BAD_SUPPLIER', 'That GSTIN is not valid');
  const stateCode = gstin ? gstin.slice(0, 2) : i.stateCode || '08';
  const opening = i.openingBalance ?? 0;
  if (!Number.isSafeInteger(opening) || opening < 0) throw new PurchaseError('BAD_AMOUNT', 'Opening balance must be zero or more');
  return { name, phone: phone ? (phone.startsWith('+91') ? phone : `+91${phone.slice(-10)}`) : null, gstin, stateCode, address: (i.address ?? '').trim().slice(0, 160) || null, openingBalance: opening };
}

export function supplierBalance(opening: Paise, bills: { amount: Paise }[], payments: { amount: Paise }[]): Paise {
  return opening + bills.reduce((a, b) => a + b.amount, 0) - payments.reduce((a, p) => a + p.amount, 0);
}

/* ---------------- purchase orders ---------------- */
export type PoStatus = 'DRAFT' | 'SENT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
export const PO_STATUS_LABEL: Record<PoStatus, string> = { DRAFT: 'Draft', SENT: 'Sent to supplier', PARTIAL: 'Part received', RECEIVED: 'Received', CANCELLED: 'Cancelled' };

export interface PoLineInput {
  productId: string;
  name: string;
  qty: number;
  /** Agreed price per unit, GST included (paise). */
  rate: Paise;
}
export interface PoLine extends PoLineInput {
  received: number;
}

export function poNumber(fy: string, seq: number): string {
  return `PO/${fy.length === 7 ? fy.slice(2) : fy}/${String(seq).padStart(4, '0')}`;
}

export function validatePoLines(lines: PoLineInput[]): PoLine[] {
  if (!lines.length) throw new PurchaseError('EMPTY', 'Add at least one item');
  if (lines.length > 100) throw new PurchaseError('BAD_LINE', 'Up to 100 items per order');
  const seen = new Set<string>();
  return lines.map((l) => {
    if (seen.has(l.productId)) throw new PurchaseError('BAD_LINE', `${l.name} is on the order twice`);
    seen.add(l.productId);
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 100_000) throw new PurchaseError('BAD_LINE', `Quantity for ${l.name} must be a whole number`);
    if (!Number.isSafeInteger(l.rate) || l.rate < 0) throw new PurchaseError('BAD_AMOUNT', `Enter the rate for ${l.name}`);
    return { productId: l.productId, name: l.name.slice(0, 80), qty: l.qty, rate: l.rate, received: 0 };
  });
}

export function poTotal(lines: { qty: number; rate: Paise }[]): Paise {
  return lines.reduce((a, l) => a + l.qty * l.rate, 0);
}

/** WhatsApp text for the supplier. */
export function poMessage(po: { poNo: string; lines: PoLineInput[]; expectedMs?: number | null }, shopName: string): string {
  const items = po.lines.map((l, i) => `${i + 1}. ${l.name} — ${l.qty} @ ₹${(l.rate / 100).toFixed(2)}`).join('\n');
  const when = po.expectedMs ? `\nPlease deliver by ${new Date(po.expectedMs).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}.` : '';
  return `Namaste! Purchase order ${po.poNo} from ${shopName}:\n${items}\nTotal ₹${(poTotal(po.lines) / 100).toFixed(2)}${when}\nPlease send the GST bill with batch and expiry. Thank you.`;
}

export interface ReceiveLineInput {
  productId: string;
  qty: number;
  batchNumber: string;
  mfgDate?: string | null;
  expiryDate?: string | null;
  mrp: Paise;
  /** Rate on the bill if it differs from the PO (paise per unit, GST included). */
  rate?: Paise;
}

/** Checks a delivery against what is still due on the PO; gives the new received counts, status and bill amount. */
export function planPoReceive(po: { status: PoStatus; lines: PoLine[] }, items: ReceiveLineInput[]): { lines: PoLine[]; status: PoStatus; billAmount: Paise; receipts: (ReceiveLineInput & { rate: Paise; name: string })[] } {
  if (po.status === 'RECEIVED' || po.status === 'CANCELLED') throw new PurchaseError('PO_CLOSED', `This order is ${PO_STATUS_LABEL[po.status].toLowerCase()}`);
  const rows = items.filter((i) => i.qty > 0);
  if (!rows.length) throw new PurchaseError('EMPTY', 'Enter what arrived');
  const lines = po.lines.map((l) => ({ ...l }));
  const receipts: (ReceiveLineInput & { rate: Paise; name: string })[] = [];
  for (const r of rows) {
    const l = lines.find((x) => x.productId === r.productId);
    if (!l) throw new PurchaseError('BAD_LINE', 'An item is not on this order');
    if (!Number.isInteger(r.qty) || r.qty < 0) throw new PurchaseError('BAD_LINE', `Quantity for ${l.name} must be a whole number`);
    if (l.received + r.qty > l.qty) throw new PurchaseError('OVER_RECEIVE', `${l.name}: only ${l.qty - l.received} still due`);
    if (!r.batchNumber?.trim()) throw new PurchaseError('BAD_LINE', `Batch number for ${l.name}`);
    const rate = r.rate ?? l.rate;
    if (!Number.isSafeInteger(rate) || rate < 0) throw new PurchaseError('BAD_AMOUNT', `Rate for ${l.name}`);
    if (rate > r.mrp) throw new PurchaseError('BAD_AMOUNT', `${l.name}: rate is above MRP — check the bill`);
    l.received += r.qty;
    receipts.push({ ...r, batchNumber: r.batchNumber.trim(), rate, name: l.name });
  }
  const done = lines.every((l) => l.received >= l.qty);
  return { lines, status: done ? 'RECEIVED' : 'PARTIAL', billAmount: receipts.reduce((a, r) => a + r.qty * r.rate, 0), receipts };
}

/* ---------------- supplier bills + payments ---------------- */
export const PAY_METHODS = ['CASH', 'UPI', 'BANK', 'CHEQUE'] as const;
export type SupplierPayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABEL: Record<SupplierPayMethod, string> = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank transfer', CHEQUE: 'Cheque' };

export function validateBill(i: { billNo: string; amount: Paise; taxAmount?: Paise; billDateMs: number }): void {
  if (!i.billNo?.trim() || i.billNo.trim().length > 30) throw new PurchaseError('BAD_LINE', "Enter the supplier's bill number");
  if (!Number.isSafeInteger(i.amount) || i.amount <= 0) throw new PurchaseError('BAD_AMOUNT', 'Enter the bill amount');
  if (i.taxAmount !== undefined && (!Number.isSafeInteger(i.taxAmount) || i.taxAmount < 0 || i.taxAmount > i.amount)) throw new PurchaseError('BAD_AMOUNT', 'GST on the bill must be less than the bill amount');
  if (!Number.isFinite(i.billDateMs)) throw new PurchaseError('BAD_LINE', 'Enter the bill date');
}

export function validatePayment(i: { amount: Paise; method: string }): void {
  if (!Number.isSafeInteger(i.amount) || i.amount <= 0) throw new PurchaseError('BAD_AMOUNT', 'Enter the amount paid');
  if (!PAY_METHODS.includes(i.method as SupplierPayMethod)) throw new PurchaseError('BAD_AMOUNT', 'Choose how you paid');
}

/** GST inside a GST-inclusive amount at one slab (used to estimate input tax on PO bills). */
export function gstInside(amount: Paise, slab: number): Paise {
  return slab > 0 ? Math.round((amount * slab) / (100 + slab)) : 0;
}

/* ---------------- expenses ---------------- */
export const EXPENSE_CATEGORIES = ['RENT', 'SALARY', 'ELECTRICITY', 'TRANSPORT', 'PACKING', 'MARKETING', 'REPAIRS', 'PHONE_INTERNET', 'FEES_TAXES', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  RENT: 'Rent',
  SALARY: 'Salary & wages',
  ELECTRICITY: 'Electricity & water',
  TRANSPORT: 'Transport & fuel',
  PACKING: 'Packing material',
  MARKETING: 'Marketing & printing',
  REPAIRS: 'Repairs & maintenance',
  PHONE_INTERNET: 'Phone & internet',
  FEES_TAXES: 'Fees, licences & bank charges',
  OTHER: 'Other',
};

export interface ExpenseInput {
  expenseId?: string;
  storeId?: string | null;
  category: ExpenseCategory;
  /** Total paid, GST included (paise). */
  amount: Paise;
  /** GST in that amount you can claim back, if the bill has your GSTIN. */
  gstAmount?: Paise;
  dateMs: number;
  note?: string | null;
  paidBy: SupplierPayMethod;
}

export function validateExpense(i: ExpenseInput): void {
  if (!EXPENSE_CATEGORIES.includes(i.category)) throw new PurchaseError('BAD_EXPENSE', 'Choose a category');
  if (!Number.isSafeInteger(i.amount) || i.amount <= 0 || i.amount > 10_000_000_00) throw new PurchaseError('BAD_EXPENSE', 'Enter the amount');
  const g = i.gstAmount ?? 0;
  if (!Number.isSafeInteger(g) || g < 0 || g >= i.amount) throw new PurchaseError('BAD_EXPENSE', 'GST must be less than the amount');
  if (!Number.isFinite(i.dateMs) || i.dateMs > Date.now() + 86_400_000) throw new PurchaseError('BAD_EXPENSE', 'Enter a date that is not in the future');
  if (!PAY_METHODS.includes(i.paidBy)) throw new PurchaseError('BAD_EXPENSE', 'Choose how you paid');
}

/* ---------------- profit and loss ---------------- */
export const SALE_MOVEMENTS = ['ONLINE_SALE', 'OFFLINE_QR_SALE', 'POS_WALKIN_SALE'] as const;
export const SALE_REVERSALS = ['CUSTOMER_RETURN', 'ORDER_CANCEL_RESTOCK'] as const;

export interface PnlInput {
  /** Taxable value (ex-GST) of each invoice and credit note in the period. */
  documents: { taxable: Paise; tax: Paise; creditNote?: boolean }[];
  /** Stock movements in the period with the batch purchase price (GST included) and GST slab of the product. */
  movements: { movement: string; qtyDelta: number; purchasePrice: Paise; gstSlab: number }[];
  expenses: { category: ExpenseCategory; amount: Paise; gstAmount?: Paise }[];
}

export interface PnlReport {
  sales: Paise;
  returns: Paise;
  netSales: Paise;
  outputGst: Paise;
  cogs: Paise;
  grossProfit: Paise;
  /** Gross profit as a percent of net sales, 1 decimal. */
  grossMarginPct: number;
  expenses: Paise;
  expensesByCategory: { category: ExpenseCategory; amount: Paise }[];
  netProfit: Paise;
  netMarginPct: number;
  /** GST on expenses you can claim back (not part of the expense). */
  expenseGst: Paise;
  invoices: number;
  creditNotes: number;
}

export function computePnl(i: PnlInput): PnlReport {
  let sales = 0;
  let returns = 0;
  let outputGst = 0;
  let invoices = 0;
  let creditNotes = 0;
  for (const d of i.documents) {
    if (d.creditNote) {
      returns += d.taxable;
      outputGst -= d.tax;
      creditNotes++;
    } else {
      sales += d.taxable;
      outputGst += d.tax;
      invoices++;
    }
  }
  let cogs = 0;
  for (const m of i.movements) {
    const isSale = (SALE_MOVEMENTS as readonly string[]).includes(m.movement);
    const isBack = (SALE_REVERSALS as readonly string[]).includes(m.movement);
    if (!isSale && !isBack) continue;
    const exGst = m.gstSlab > 0 ? (m.purchasePrice * 100) / (100 + m.gstSlab) : m.purchasePrice;
    cogs += -m.qtyDelta * exGst; // sales are negative deltas → cost up; returns positive → cost down
  }
  cogs = Math.round(cogs);
  const byCat = new Map<ExpenseCategory, number>();
  let expenses = 0;
  let expenseGst = 0;
  for (const e of i.expenses) {
    const net = e.amount - (e.gstAmount ?? 0);
    expenses += net;
    expenseGst += e.gstAmount ?? 0;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + net);
  }
  const netSales = sales - returns;
  const grossProfit = netSales - cogs;
  const netProfit = grossProfit - expenses;
  const pct = (x: number) => (netSales > 0 ? Math.round((x / netSales) * 1000) / 10 : 0);
  return {
    sales,
    returns,
    netSales,
    outputGst,
    cogs,
    grossProfit,
    grossMarginPct: pct(grossProfit),
    expenses,
    expensesByCategory: [...byCat.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    netProfit,
    netMarginPct: pct(netProfit),
    expenseGst,
    invoices,
    creditNotes,
  };
}
