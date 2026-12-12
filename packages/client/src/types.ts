/**
 * DataClient — everything the web app needs from the backend.
 * Two implementations:
 *   FirebaseDataClient  Firestore + Cloud Functions + edge worker (production)
 *   DemoDataClient      in-browser store using the SAME shared planners (preview / offline dev)
 *
 * Two independent sessions exist side by side: the staff session (seller portal + POS)
 * and the walk-in guest session (store QR storefront).
 */
import type { ExpenseCategory, ExpenseInput, PnlReport, PoLine, PoLineInput, PoStatus, ReceiveLineInput, SupplierInput, SupplierPayMethod, RepeatEvery, RepeatPayment, ReturnItemInput, ReturnLine, ReturnStatus, Banner, BannerInput, Coupon, CouponInput, DeviceInfo, Notif, RatingInput, SaleEvent, SaleInput as SaleEventInput, Slot, StoreHours, BatchState, ComplianceStatus, GstSlab, HsnInput, InvoiceComputation, KycDocType, KycStatus, OnlinePaymentMethod, OrderStatus, PaymentMethod, PaymentStatus, PickLine, RiderVehicle, Role, SalesChannel, StockMovement, StoreType, TaxType, TicketCategory, Uqc, ZoneInput, HygieneAnswer, HygieneKind, PayoutMethod, RiderFix, SecurityStatus, TrustedProfile } from '@pansari/shared';

export interface PinInput {
  mode: 'new' | 'trust' | 'change';
  pin: string;
  currentPin?: string;
  deviceId: string;
  label: string;
  platform: 'web' | 'android' | 'ios';
}

export interface AppUser {
  uid: string;
  phone: string | null;
  email?: string | null;
  displayName: string | null;
  role: Role | 'anonymous';
  vendorId?: string;
  storeIds?: string[];
  scopedStoreId?: string;
  qrExp?: number;
  isAnonymous: boolean;
}

export interface StoreInfo {
  storeId: string;
  vendorId: string;
  name: string;
  type: StoreType;
  addressLine: string;
  city: string;
  pincode: string;
  stateCode: string;
  upiVpa: string | null;
  acceptsWalkInQr: boolean;
  qrKeyVersion: number;
  /** Map pin (zones editor, rider directions). */
  location?: { lat: number; lng: number } | null;
  /** Opening hours for delivery (IST); missing = 7 am – 10 pm. */
  hours?: StoreHours | null;
}

export interface ProductInfo {
  productId: string;
  name: string;
  nameHi: string | null;
  category: string;
  brand: string | null;
  barcode: string | null;
  unit: Uqc;
  netQuantity: string;
  hsnCode: string;
  gstSlab: GstSlab;
  taxType: TaxType;
  mrp: number;
  manufacturerName: string | null;
  countryOfOrigin: string;
  fssaiRequired: boolean;
  complianceStatus: ComplianceStatus;
  complianceNote: string | null;
  isPublished: boolean;
}

export interface InventoryRow {
  storeId: string;
  productId: string;
  product: ProductInfo;
  /** Price as stored (excludes GST when product.taxType is EXCLUSIVE). Owners edit this. */
  sellingPrice: number;
  /** What the customer pays per unit, GST included — show this on shelves, cards, carts and the POS. */
  shelfPrice: number;
  mrp: number;
  onHand: number;
  reorderThreshold: number;
  aisleBinCode: string;
  isListed: boolean;
  lowStock: boolean;
  nearestExpiryMs: number | null;
  nextBatchNumber: string | null;
  /** Shop catalogue only: festival sale price per unit (GST included) while a sale is live. */
  salePrice?: number | null;
  salePercent?: number | null;
  saleName?: string | null;
}

export interface LedgerRow {
  id: string;
  storeId: string;
  productId: string;
  productName: string;
  batchId: string | null;
  movement: StockMovement;
  qtyDelta: number;
  balanceAfter: number;
  refType: string;
  refId: string;
  reason: string | null;
  byUid: string;
  atMs: number;
}

export interface InvoiceRow {
  invoiceId: string;
  invoiceNo: string;
  kind: 'B2B' | 'B2C';
  storeId: string;
  orderId: string;
  issuedMs: number;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  buyer: { name: string | null; gstin: string | null; address: string | null; placeOfSupplyStateCode: string };
  sellerSnapshot: { legalName: string; tradeName: string; gstin: string | null; fssaiLicenseNo: string | null; address: string; stateCode: string };
  computation: InvoiceComputation;
  irn: string | null;
  ackNo: string | null;
}

export interface ProductInput {
  productId?: string;
  name: string;
  nameHi?: string;
  category: string;
  brand?: string;
  barcode?: string;
  unit: Uqc;
  netQuantity: string;
  hsnCode: string;
  taxType: TaxType;
  mrp: number;
  manufacturerName?: string;
  manufacturerAddress?: string;
  countryOfOrigin?: string;
  customerCareDetails?: string;
  fssaiRequired?: boolean;
}

export interface InwardInput {
  storeId: string;
  productId: string;
  batchNumber: string;
  mfgDate: string | null; // YYYY-MM-DD
  expiryDate: string | null;
  qty: number;
  purchasePrice: number;
  mrp: number;
  reference: string;
}

export interface AdjustInput {
  storeId: string;
  productId: string;
  batchId: string;
  movement: 'CUSTOMER_RETURN' | 'DAMAGED_WRITE_OFF' | 'CYCLE_COUNT_ADJUSTMENT';
  qty?: number;
  countedQty?: number;
  reason: string;
}

export interface SaleInput {
  storeId: string;
  channel: 'POS_WALKIN' | 'OFFLINE_QR';
  items?: { productId: string; qty: number }[];
  tempCartId?: string;
  payment: { method: 'CASH' | 'UPI_QR' | 'CARD' | 'KHATA'; providerRef?: string | null };
  buyer?: { name?: string | null; gstin?: string | null; address?: string | null };
  simulateOutcome?: 'success' | 'fail';
  /** Required when payment.method is KHATA: the customer's credit account. Counter only. */
  khataAccountId?: string;
  /** Bill made while the counter was offline: same ref is never billed twice. */
  clientRef?: string;
  offlineAtMs?: number;
}

/* ------------------------------------------------------------------ khata (udhaar) */
export interface KhataAccountRow {
  accountId: string;
  vendorId: string;
  name: string;
  phone: string;
  creditLimit: number;
  balance: number;
  note: string | null;
  lastEntryMs: number | null;
  createdMs: number;
}
export interface KhataEntryRow {
  entryId: string;
  accountId: string;
  kind: 'CREDIT_SALE' | 'PAYMENT' | 'OPENING';
  amount: number;
  balanceAfter: number;
  method: 'CASH' | 'UPI' | null;
  invoiceNo: string | null;
  note: string | null;
  atMs: number;
}
export interface KhataAccountInput {
  /** Set to edit an account; the phone of an existing account can't change. */
  accountId?: string;
  name: string;
  phone: string;
  creditLimit: number;
  note?: string | null;
  /** New accounts only: dues carried over from the paper khata. */
  openingBalance?: number;
}

export interface SaleResult {
  orderId: string;
  invoiceId: string;
  invoiceNo: string;
  kind: 'B2B' | 'B2C';
  grandTotal: number;
  totalTax: number;
}

export interface GuestCart {
  cartId: string;
  storeId: string;
  items: { productId: string; qty: number }[];
  status: 'OPEN' | 'CHECKOUT_PENDING' | 'CONSUMED' | 'EXPIRED';
  expiresAtMs: number;
  guestUid: string;
}

export interface HsnRow {
  hsnCode: string;
  description: string;
  gstSlab: GstSlab;
}

/* ------------------------------------------------------------------ */
/* Customer (online delivery)                                          */
/* ------------------------------------------------------------------ */

export interface Address {
  id: string;
  label: string;
  line1: string;
  line2?: string;
  city: string;
  pincode: string;
  stateCode: string;
  location: { lat: number; lng: number };
}

export interface AddressInput {
  id?: string;
  label: string;
  line1: string;
  line2?: string;
  pincode: string;
  /** From "use my location"; otherwise the pincode centre is used. */
  location?: { lat: number; lng: number } | null;
}

export interface CustomerProfile {
  uid: string;
  phone: string | null;
  displayName: string | null;
  addresses: Address[];
  walletBalance: number;
}

export interface DeliveryCheck {
  serviceable: boolean;
  reason: 'OK' | 'OUTSIDE_ZONES' | 'NO_STORE_IN_ZONE' | 'TOO_FAR' | 'UNKNOWN_PINCODE';
  storeId: string | null;
  storeName: string | null;
  etaMinutes: number | null;
  distanceMeters: number | null;
  baseDeliveryFee: number;
  freeDeliveryAbove: number;
  surgeMultiplierBps: number;
}

export interface PlaceOrderInput {
  addressId: string;
  items: { productId: string; qty: number }[];
  paymentMethod: OnlinePaymentMethod;
  /** Must match the store the app quoted; the server re-checks serviceability. */
  storeId: string;
  /** API hold: outcome of the mock UPI / card payment. */
  simulateOutcome?: 'success' | 'fail';
  /** Offer code typed or tapped in the cart. */
  couponCode?: string | null;
  /** Rider tip in paise (goes fully to the rider; not on the GST invoice). */
  tip?: number;
  /** Deliver in this slot instead of now (required while the store is closed). */
  slot?: { startMs: number; endMs: number } | null;
}

/** What the cart shows, priced by the same rules as placeOrder (sale prices, coupon, delivery, tip). */
export interface CartQuote {
  storeId: string;
  /** Before the festival sale, GST included. */
  mrpTotal: number;
  itemsTotal: number;
  saleSavings: number;
  deliveryFee: number;
  deliveryFeeBefore: number;
  couponCode: string | null;
  couponDiscount: number;
  freeDelivery: boolean;
  /** Why the typed code did not apply (the rest of the quote ignores it). */
  couponError: string | null;
  tip: number;
  roundOff: number;
  grandTotal: number;
  payable: number;
  /** productId → sale applied */
  sale: Record<string, { name: string; percentOff: number; unitPrice: number }>;
}

/** Live offers for a store's shoppers. */
export interface ShopPromos {
  banners: Banner[];
  popups: Banner[];
  sales: SaleEvent[];
  /** Codes shown in the cart's offer list. */
  coupons: Coupon[];
  /** null = the owner has not set hours: orders any time; slots follow 7 am – 10 pm. */
  hours: StoreHours | null;
}

export interface PromoBundle {
  banners: Banner[];
  sales: SaleEvent[];
  coupons: Coupon[];
}

export type PromoKind = 'banner' | 'sale' | 'coupon';

export interface RatingRow {
  orderId: string;
  storeId: string;
  riderUid: string | null;
  riderName: string | null;
  stars: number;
  riderStars: number | null;
  tags: string[];
  comment: string | null;
  customerName: string | null;
  atMs: number;
}

export interface LoginRow {
  uid: string;
  name: string | null;
  role: string;
  device: string;
  atMs: number;
}

export interface DeviceRegistration {
  deviceId: string;
  label: string;
  platform: 'web' | 'android' | 'ios';
  pushToken?: string | null;
  /** True right after an OTP sign-in: also records a login in the audit log. */
  isLogin?: boolean;
}

export type { Banner, BannerInput, Coupon, CouponInput, DeviceInfo, Notif, RatingInput, SaleEvent, SaleEventInput, Slot, StoreHours };

export interface OrderRow {
  orderId: string;
  channel: SalesChannel;
  storeId: string;
  storeName: string;
  status: OrderStatus;
  statusHistory: { status: OrderStatus; at: number; by: string }[];
  lines: { productId: string; name: string; qty: number; unit: Uqc; unitPrice: number }[];
  charges: { code: string; name: string; amount: number }[];
  itemsTotal: number;
  totalTax: number;
  grandTotal: number;
  payment: { method: PaymentMethod; status: PaymentStatus };
  deliveryAddress: Address | null;
  etaMinutes: number | null;
  placedMs: number;
  invoiceId: string | null;
  invoiceNo: string | null;
  cancelReason: string | null;
  /** Only for the customer who placed it, while the order is on its way. */
  deliveryOtp?: string | null;
  customerPhone?: string | null;
  customerName?: string | null;
  /** Phase 4: rider assigned by the store (null = store delivers itself). */
  riderUid?: string | null;
  riderName?: string | null;
  riderPhone?: string | null;
  /** Rider attached a proof-of-delivery photo. */
  hasPod?: boolean;
  /** Festival sale: price per unit before the sale, per product. */
  listPrices?: Record<string, number>;
  couponCode?: string | null;
  couponDiscount?: number;
  saleSavings?: number;
  tip?: number;
  /** grandTotal + tip — what the customer pays. */
  payable?: number;
  /** Scheduled delivery window. */
  slot?: { startMs: number; endMs: number } | null;
  rating?: { stars: number; riderStars: number | null; tags: string[]; comment: string | null; atMs: number } | null;
  /** Returns: total refunded so far for returned items, and the latest request's state. */
  refundedAmount?: number;
  returnStatus?: ReturnStatus | null;
  /** When it was delivered (for the 48-hour return window). */
  deliveredMs?: number | null;
}

/* ------------------------------------------------------------------ returns + credit notes */
export interface ReturnRow {
  returnId: string;
  orderId: string;
  storeId: string;
  customerName: string | null;
  status: ReturnStatus;
  items: ReturnLine[];
  refund: number;
  note: string | null;
  requestedMs: number;
  decidedMs: number | null;
  decisionNote: string | null;
  /** Products put back on the shelf on approval. */
  restocked: string[];
  creditNoteNo: string | null;
}
export interface ReturnRequestInput {
  orderId: string;
  items: ReturnItemInput[];
  note?: string | null;
}
export interface ReturnDecisionInput {
  decision: 'APPROVED' | 'REJECTED';
  /** Product ids fit to sell again (approve only). */
  restock: string[];
  note?: string | null;
}
export interface CreditNoteRow {
  creditNoteId: string;
  creditNoteNo: string;
  invoiceId: string | null;
  invoiceNo: string | null;
  orderId: string;
  storeId: string;
  issuedMs: number;
  grandTotal: number;
  buyer: InvoiceRow['buyer'];
  computation: InvoiceComputation;
  returnId: string;
}

export interface WalletTxn {
  id: string;
  kind: 'TOPUP' | 'ORDER_DEBIT' | 'REFUND' | 'ADJUSTMENT' | 'REWARD';
  amount: number;
  balanceAfter: number;
  refId: string | null;
  note: string | null;
  atMs: number;
}

export interface TicketInput {
  category: TicketCategory;
  subject: string;
  orderId?: string | null;
  storeId?: string | null;
  transcript: { from: 'user' | 'bot'; text: string; at: number }[];
}

export interface TicketRow {
  id: string;
  category: TicketCategory;
  subject: string;
  orderId: string | null;
  storeId: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  createdBy: string;
  creatorRole: string;
  createdMs: number;
  transcript: { from: 'user' | 'bot' | 'agent'; text: string; at: number }[];
}

/* ------------------------------------------------------------------ */
/* Phase 4: super admin, staff picker, rider, compliance               */
/* ------------------------------------------------------------------ */

export interface UserRow {
  uid: string;
  phone: string | null;
  displayName: string | null;
  role: Role;
  vendorId: string | null;
  storeIds: string[];
  /** Riders only. */
  homeStoreId: string | null;
}

export interface RoleInput {
  /** Existing user, or give a phone number to find / create the account. */
  uid?: string;
  phone?: string;
  displayName?: string;
  role: Role;
  vendorId?: string | null;
  storeIds?: string[];
  /** Riders: the store they collect orders from. */
  homeStoreId?: string | null;
}

export interface ZoneRow {
  zoneId: string;
  name: string;
  geometryJson: string;
  storeIds: string[];
  baseDeliveryFee: number;
  freeDeliveryAbove: number;
  surgeMultiplierBps: number;
  isActive: boolean;
}

export interface AuditRow {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  target: { collection: string; id: string };
  before: string | null;
  after: string | null;
  atMs: number;
}

export interface RiderProfile {
  uid: string;
  name: string;
  phone: string;
  vehicleType: RiderVehicle;
  vehicleNumber: string | null;
  kycStatus: KycStatus;
  isOnline: boolean;
  homeStoreId: string | null;
  codCashInHand: number;
  earningsBalance: number;
  activeOrderIds: string[];
  lastSeenMs: number | null;
}

export interface KycDocRow {
  id: string;
  ownerUid: string;
  ownerType: 'VENDOR' | 'RIDER';
  ownerName: string | null;
  vendorId: string | null;
  docType: KycDocType;
  fileName: string;
  status: KycStatus;
  reviewNote: string | null;
  createdMs: number;
  reviewedMs: number | null;
}

export interface KycUploadInput {
  docType: KycDocType;
  file: Blob;
  fileName: string;
  /** Required for Aadhaar: the uploader confirms only the last 4 digits are visible. */
  maskedConfirmed?: boolean;
  /** Phone app: a small data: URL of the photo (React Native Blobs cannot be read back in the demo). */
  preview?: string;
}

export interface RiderCashRow {
  id: string;
  riderUid: string;
  storeId: string;
  kind: 'COLLECT' | 'DEPOSIT';
  amount: number;
  balanceAfter: number;
  orderId: string | null;
  confirmedBy: string | null;
  atMs: number;
}

export interface RecallInput {
  productId: string;
  /** Empty = recall every batch of the product. */
  batchNumbers: string[];
  reason: string;
}

export interface RecallRow {
  id: string;
  productId: string;
  productName: string;
  batchNumbers: string[];
  reason: string;
  status: 'ACTIVE' | 'COMPLETED';
  unitsRemoved: number;
  initiatedBy: string;
  createdMs: number;
  completedMs: number | null;
}

export interface RecallResult {
  recallId: string;
  unitsRemoved: number;
  stores: { storeId: string; unitsRemoved: number }[];
  /** Units from these batches already sold (counter, QR or online) — for customer outreach. */
  unitsSold: number;
  /** Open delivery orders still holding a recalled packet; they cannot be dispatched. */
  openOrderIds: string[];
}

export interface PickTask {
  order: OrderRow;
  lines: PickLine[];
}

export interface PayoutRow {
  id: string;
  riderUid: string;
  riderName: string | null;
  amount: number;
  method: PayoutMethod;
  reference: string;
  paidBy: string;
  atMs: number;
}

export interface HygieneInput {
  storeId: string;
  kind: HygieneKind;
  answers: HygieneAnswer[];
  temperatureC: number | null;
}

export interface HygieneRow extends HygieneInput {
  id: string;
  storeName: string | null;
  submittedBy: string;
  submittedByName: string | null;
  submittedMs: number;
  /** Any "no" answer or temperature out of range. */
  flagged: boolean;
  reviewStatus: 'PENDING' | 'OK' | 'ACTION_REQUIRED';
  reviewNote: string | null;
}

export interface PhotoInput {
  file: Blob;
  fileName: string;
  /** Phone app: small data: URL (see KycUploadInput.preview). */
  preview?: string;
}

export interface DataClient {
  readonly mode: 'demo' | 'firebase';
  /**
   * False while no payment gateway is connected on a live project: online orders are cash on delivery
   * (or an existing wallet balance), wallet top-up and walk-in in-app UPI are hidden. Demo is always true.
   */
  readonly onlinePayments: boolean;

  /* staff session */
  onAuthChange(cb: (u: AppUser | null) => void): () => void;
  sendOtp(phoneE164: string): Promise<{ verificationId: string }>;
  verifyOtp(verificationId: string, code: string): Promise<AppUser>;
  signOut(): Promise<void>;
  demoAccounts?(): { label: string; phone: string; note: string }[];

  /* PIN sign-in (rules in @pansari/shared ops/pin.ts). Sign-up = OTP + verified email + PIN. */
  /** Signed in: what is still missing (email, PIN, this device). */
  securityStatus(deviceId: string): Promise<SecurityStatus>;
  /** Sends a verification link to this email; the email is saved once the person opens it. */
  sendEmailVerification(email: string): Promise<void>;
  /** After the person opened the link. Throws code SESSION_ENDED if they must sign in again. */
  refreshEmailVerified(): Promise<boolean>;
  /** new = first / forgotten PIN (fresh OTP or email sign-in); trust = existing PIN on a new device; change = from a PIN session. */
  savePin(input: PinInput): Promise<void>;
  /** People trusted on this device, newest first. */
  trustedProfiles(): Promise<TrustedProfile[]>;
  forgetProfile(uid: string): Promise<void>;
  pinLogin(uid: string, deviceId: string, pin: string): Promise<AppUser>;
  /** Free sign-in link by email (forgot PIN / new device). Demo returns the code it would show. */
  sendEmailLoginLink(email: string, returnUrl: string): Promise<{ demoCode?: string }>;
  isEmailLoginLink(url: string): boolean;
  /** The email this browser asked a link for, if any (so the person need not type it again). */
  pendingEmailLogin(): Promise<string | null>;
  /** Web page the email link opens: signs in here. */
  completeEmailLogin(url: string, email: string): Promise<AppUser>;
  /** After completeEmailLogin in a browser: a 6-digit code to type into the phone app. */
  createLoginCode(): Promise<{ code: string }>;
  redeemLoginCode(email: string, code: string): Promise<AppUser>;
  resetDemo?(): void;
  /** Firebase only: one-time setup that makes the configured phone the shop owner and loads the sample shop. */
  bootstrap?(): Promise<{ stores: number; products: number }>;
  /** Demo only: a genuine poster link without signing in, for trying the walk-in flow. */
  demoPoster?(storeId: string): Promise<{ url: string; token: string }>;

  /* catalogue + stock (seller / staff) */
  listStores(): Promise<StoreInfo[]>;
  getStore(storeId: string): Promise<StoreInfo | null>;
  listHsn(): Promise<HsnRow[]>;
  listProducts(): Promise<ProductInfo[]>;
  upsertProduct(input: ProductInput): Promise<{ productId: string; gstSlab: number; sentForReview: boolean }>;
  reviewProduct?(productId: string, decision: 'APPROVED' | 'REJECTED', note?: string): Promise<void>;
  listInventory(storeId: string): Promise<InventoryRow[]>;
  listBatches(storeId: string, productId: string): Promise<BatchState[]>;
  setStorePrice(storeId: string, productId: string, sellingPrice: number): Promise<void>;
  updateShelf(storeId: string, productId: string, patch: { aisleBinCode: string; reorderThreshold: number; isListed: boolean }): Promise<void>;
  inwardStock(input: InwardInput): Promise<{ onHand: number; warning: string | null }>;
  adjustStock(input: AdjustInput): Promise<{ onHand: number }>;
  listLedger(storeId: string, max?: number): Promise<LedgerRow[]>;

  /* billing */
  commitSale(input: SaleInput): Promise<SaleResult>;
  listInvoices(opts: { fromMs: number; toMs: number; storeId?: string }): Promise<InvoiceRow[]>;
  invoicePdf(invoiceId: string, format: 'A4' | 'THERMAL_80MM'): Promise<Blob>;
  signStoreQr(storeId: string): Promise<{ url: string; token: string }>;
  redeemCheckout(token: string): Promise<{ cartId: string; storeId: string; guestUid: string }>;
  getCart(cartId: string): Promise<GuestCart | null>;

  /* walk-in guest session */
  onGuestChange(cb: (u: AppUser | null) => void): () => void;
  resolveStoreQr(storeId: string, token: string): Promise<StoreInfo>;
  startGuestSession(storeId: string, token: string, turnstileToken: string): Promise<AppUser>;
  guestInventory(storeId: string): Promise<InventoryRow[]>;
  saveGuestCart(storeId: string, items: { productId: string; qty: number }[], cartId?: string): Promise<GuestCart>;
  createCheckoutToken(cartId: string): Promise<{ token: string; expiresAtMs: number }>;
  guestCommitSale(input: SaleInput): Promise<SaleResult>;
  guestInvoice(invoiceId: string): Promise<InvoiceRow | null>;
  /** Bills issued to the current walk-in session (newest first). */
  guestInvoices(): Promise<InvoiceRow[]>;
  guestInvoicePdf(invoiceId: string): Promise<Blob>;
  sendGuestLinkOtp(phoneE164: string): Promise<{ verificationId: string }>;
  confirmGuestLink(verificationId: string, code: string): Promise<AppUser>;

  /* customer: online delivery (uses the main signed-in session) */
  /** Stores that deliver, for browsing before an address is chosen. */
  deliveryStores(): Promise<StoreInfo[]>;
  /** Public catalogue of one store (listed, approved, priced items). */
  shopCatalog(storeId: string): Promise<InventoryRow[]>;
  checkDelivery(input: { pincode: string; location?: { lat: number; lng: number } | null }): Promise<DeliveryCheck>;
  myProfile(): Promise<CustomerProfile>;
  saveProfileName(displayName: string): Promise<void>;
  saveAddress(input: AddressInput): Promise<Address>;
  deleteAddress(addressId: string): Promise<void>;
  placeOrder(input: PlaceOrderInput): Promise<{ orderId: string; grandTotal: number; etaMinutes: number | null }>;
  myOrders(): Promise<OrderRow[]>;
  getOrder(orderId: string): Promise<OrderRow | null>;
  cancelMyOrder(orderId: string, reason: string): Promise<{ refunded: number }>;
  myInvoicePdf(invoiceId: string): Promise<Blob>;
  walletTxns(): Promise<WalletTxn[]>;
  topUpWallet(amount: number, simulateOutcome?: 'success' | 'fail'): Promise<{ balance: number }>;

  /* operator: online orders */
  listOnlineOrders(storeId: string, opts?: { includeClosed?: boolean }): Promise<OrderRow[]>;
  advanceOrder(orderId: string, to: OrderStatus, opts?: { otp?: string; reason?: string }): Promise<{ status: OrderStatus; invoiceNo: string | null }>;
  /** Demo only: lets a customer-only device play the store's part and move their own order one step on. */
  demoAdvanceOrder?(orderId: string): Promise<{ status: OrderStatus; invoiceNo: string | null }>;

  /* Phase 4 · super admin */
  listUsers(): Promise<UserRow[]>;
  setUserRole(input: RoleInput): Promise<UserRow>;
  listZones(): Promise<ZoneRow[]>;
  saveZone(input: ZoneInput): Promise<ZoneRow>;
  upsertHsn(input: HsnInput): Promise<{ productsUpdated: number }>;
  /** Super admin + compliance. Newest first. */
  listAudit(opts?: { max?: number; actionPrefix?: string }): Promise<AuditRow[]>;
  /** Super admin + compliance: every listing, any vendor. */
  listAllProducts(): Promise<(ProductInfo & { vendorId: string })[]>;

  /* Phase 4 · staff picker */
  pickTask(orderId: string): Promise<PickTask>;

  /* Phase 4 · rider (also uses advanceOrder for pick-up / start / deliver) */
  myRider(): Promise<RiderProfile>;
  saveRiderProfile(patch: { name: string; vehicleType: RiderVehicle; vehicleNumber: string | null }): Promise<void>;
  setRiderShift(online: boolean, location?: { lat: number; lng: number } | null): Promise<void>;
  myKycDocs(): Promise<KycDocRow[]>;
  uploadKyc(input: KycUploadInput): Promise<KycDocRow>;
  riderOrders(): Promise<OrderRow[]>;
  riderCash(riderUid?: string): Promise<RiderCashRow[]>;

  /* Phase 4 · store operator ↔ riders */
  listStoreRiders(storeId: string): Promise<RiderProfile[]>;
  assignRider(orderId: string, riderUid: string | null): Promise<void>;
  receiveCodCash(storeId: string, riderUid: string, amount: number): Promise<{ codCashInHand: number }>;

  /* Phase 4 extras · payouts, proof of delivery, live tracking */
  payRider(riderUid: string, amount: number, method: PayoutMethod, reference: string, opts?: { sendVia: 'razorpayx'; destination: PayoutDestination }): Promise<{ earningsBalance: number }>;
  listPayouts(riderUid?: string): Promise<PayoutRow[]>;
  attachPod(orderId: string, photo: PhotoInput): Promise<void>;
  podUrl(orderId: string): Promise<string | null>;
  pingRiderLocation(loc: { lat: number; lng: number }): Promise<void>;
  /** Customer (or the store) sees where the rider is while the order is with them. */
  trackRider(orderId: string): Promise<RiderFix | null>;

  /* Phase 4 extras · hygiene checklists */
  submitHygieneCheck(input: HygieneInput): Promise<HygieneRow>;
  listHygieneChecks(opts?: { storeId?: string; days?: number; flaggedOnly?: boolean }): Promise<HygieneRow[]>;
  reviewHygieneCheck(id: string, status: 'OK' | 'ACTION_REQUIRED', note?: string): Promise<void>;

  /* Phase 4 · compliance */
  listKycDocs(opts?: { status?: KycStatus | 'ALL' }): Promise<KycDocRow[]>;
  kycFileUrl(docId: string): Promise<string | null>;
  reviewKyc(docId: string, decision: 'VERIFIED' | 'REJECTED', note?: string): Promise<{ ownerStatus: KycStatus }>;
  listRecalls(): Promise<RecallRow[]>;
  createRecall(input: RecallInput): Promise<RecallResult>;
  completeRecall(recallId: string): Promise<void>;

  /* khata (udhaar) — shop owner + staff; customers see their own */
  listKhata(): Promise<KhataAccountRow[]>;
  saveKhataAccount(input: KhataAccountInput): Promise<KhataAccountRow>;
  recordKhataPayment(input: { accountId: string; amount: number; method: 'CASH' | 'UPI'; note?: string | null }): Promise<{ balance: number }>;
  listKhataEntries(accountId: string): Promise<KhataEntryRow[]>;
  /** Customer: their khata at the shop (matched by their mobile number), with recent entries. */
  myKhata(): Promise<{ accounts: KhataAccountRow[]; entries: KhataEntryRow[] }>;

  /* Phase 6 · promotions (festival banners, popup, sale prices, coupons) */
  /** Public: live banners, popups, sales, visible coupons and store hours for a store's shoppers. */
  shopPromos(storeId: string): Promise<ShopPromos>;
  /** Customer: prices the cart exactly as placeOrder will. */
  quoteOrder(input: PlaceOrderInput): Promise<CartQuote>;
  /** Shop owner: every banner, sale and coupon (live, scheduled and ended). */
  listPromos(): Promise<PromoBundle>;
  saveBanner(input: BannerInput & { notify?: boolean }): Promise<Banner>;
  saveSale(input: SaleEventInput): Promise<SaleEvent>;
  saveCoupon(input: CouponInput & { notify?: boolean }): Promise<Coupon>;
  setPromoActive(kind: PromoKind, id: string, active: boolean): Promise<void>;
  deletePromo(kind: PromoKind, id: string): Promise<void>;
  setStoreHours(storeId: string, hours: StoreHours): Promise<void>;

  /* Phase 6 · ratings */
  rateOrder(input: RatingInput): Promise<void>;
  /** Shop owner / staff: newest first. */
  listRatings(storeId: string, max?: number): Promise<RatingRow[]>;

  /* Phase 6 · notifications */
  /** Bell inbox for the signed-in person (their own + their store's + their role's + shop offers). Newest first. */
  listNotifications(max?: number): Promise<Notif[]>;

  /* Phase 6 · sessions */
  /** Registers / refreshes this device (and its push token). Returns revoked=true when it was signed out from another device. */
  registerDevice(input: DeviceRegistration): Promise<{ revoked: boolean }>;
  listDevices(): Promise<DeviceInfo[]>;
  signOutDevice(deviceId: string): Promise<void>;
  /** Signs every device out (this one too). */
  signOutEverywhere(): Promise<void>;
  /** Shop owner: who signed in to the shop's apps, newest first. Super admin: everyone. */
  listLogins(max?: number): Promise<LoginRow[]>;

  /* returns + partial refunds */
  /** Customer: report damaged / missing / wrong items on a delivered order (within 48 hours). */
  requestReturn(input: ReturnRequestInput): Promise<ReturnRow>;
  /** Customer: their own (optionally one order). Store staff: their store's (storeId required). */
  listReturns(opts: { orderId?: string; storeId?: string; status?: ReturnStatus | 'ALL' }): Promise<ReturnRow[]>;
  /** Store owner / staff: approve (wallet refund + credit note + optional restock) or reject. */
  decideReturn(returnId: string, input: ReturnDecisionInput): Promise<ReturnRow>;
  /** Shop owner / staff: credit notes issued in a period (for GSTR-1). */
  listCreditNotes(opts: { fromMs: number; toMs: number; storeId?: string }): Promise<CreditNoteRow[]>;

  /* stage 3: loyalty, referral, wishlist, back-in-stock, repeat orders (customer) */
  myRewards(): Promise<RewardsSummary>;
  /** Points → wallet money (1 point = ₹1, at least 50). */
  redeemPoints(points: number): Promise<{ points: number; walletBalance: number }>;
  applyReferral(code: string): Promise<RewardsSummary>;
  /** Product ids on the wishlist, newest first. */
  listWishlist(): Promise<string[]>;
  setWishlist(productId: string, on: boolean): Promise<void>;
  /** "Tell me when it is back" — product ids at a store. */
  listStockAlerts(storeId: string): Promise<string[]>;
  setStockAlert(storeId: string, productId: string, on: boolean): Promise<void>;
  listRepeatOrders(): Promise<RepeatOrderRow[]>;
  saveRepeatOrder(input: RepeatOrderInput): Promise<RepeatOrderRow>;
  setRepeatActive(repeatId: string, active: boolean): Promise<void>;
  deleteRepeatOrder(repeatId: string): Promise<void>;
  /** Places the repeat order now (same checks as a normal order); the schedule moves on. */
  runRepeatNow(repeatId: string): Promise<{ orderId: string }>;

  /* stage 5: buying + books (shop owner; staff can see and receive their store's purchase orders) */
  listSuppliers(): Promise<SupplierRow[]>;
  saveSupplier(input: SupplierInput): Promise<SupplierRow>;
  listPurchaseOrders(opts?: { storeId?: string; status?: PoStatus | 'OPEN' | 'ALL' }): Promise<PurchaseOrderRow[]>;
  savePurchaseOrder(input: PurchaseOrderInput): Promise<PurchaseOrderRow>;
  setPurchaseOrderStatus(poId: string, status: 'SENT' | 'CANCELLED'): Promise<void>;
  /** Adds FEFO batches for what arrived and books the supplier's bill against the PO. */
  receivePurchaseOrder(input: PoReceiveInput): Promise<{ status: PoStatus; billId: string; billAmount: number }>;
  listSupplierBills(opts?: { supplierId?: string; fromMs?: number; toMs?: number }): Promise<SupplierBillRow[]>;
  addSupplierBill(input: SupplierBillInput): Promise<SupplierBillRow>;
  listSupplierPayments(opts?: { supplierId?: string; fromMs?: number; toMs?: number }): Promise<SupplierPaymentRow[]>;
  paySupplier(input: SupplierPaymentInput): Promise<SupplierPaymentRow>;
  listExpenses(opts: { fromMs: number; toMs: number; storeId?: string }): Promise<ExpenseRow[]>;
  saveExpense(input: ExpenseInput): Promise<ExpenseRow>;
  deleteExpense(expenseId: string): Promise<void>;
  profitAndLoss(opts: { fromMs: number; toMs: number; storeId?: string }): Promise<PnlReport>;

  /* stage 6: attendance (staff + riders clock in; owner sees the register) */
  clockIn(input: { storeId: string; location: { lat: number; lng: number } | null }): Promise<AttendanceRow>;
  clockOut(input: { location: { lat: number; lng: number } | null }): Promise<AttendanceRow>;
  myAttendance(): Promise<{ open: AttendanceRow | null; recent: AttendanceRow[] }>;
  listAttendance(opts: { fromMs: number; toMs: number; storeId?: string }): Promise<AttendanceRow[]>;

  /* stage 7: integrations */
  /** 'mock' = test-mode buttons; 'link' = pay on Razorpay's page, the order is placed when the payment arrives. */
  readonly onlineCheckout: 'mock' | 'link' | 'off';
  /** Customer: starts a Razorpay payment for the cart (live mode). Open `url`, then poll paymentSession. */
  startOnlinePayment(input: PlaceOrderInput & { payable: number }): Promise<{ sessionId: string; url: string; testMode: boolean }>;
  paymentSession(sessionId: string): Promise<PaymentSession>;
  /** Owner / admin: which outside services are on and which keys are missing. */
  integrationStatus(): Promise<IntegrationStatus>;
  /** Shop: send the khata reminder on WhatsApp Business (when on). `sent: false` = use the wa.me link instead. */
  sendKhataReminder(accountId: string): Promise<{ sent: boolean }>;

  /* support (all roles) */
  createSupportTicket(input: TicketInput): Promise<{ ticketId: string }>;
  listSupportTickets(): Promise<TicketRow[]>;
  setTicketStatus?(ticketId: string, status: TicketRow['status']): Promise<void>;
}

/* ---------------- stage 3: rewards, wishlist, alerts, repeat orders ---------------- */
export interface RewardEntry {
  id: string;
  kind: 'EARN' | 'REDEEM' | 'CLAWBACK' | 'REFERRAL';
  /** Points (+/−); 0 for a referral cash reward. */
  points: number;
  /** Wallet paise credited (redeem, referral). */
  amount: number;
  refId: string | null;
  note: string;
  atMs: number;
}
export interface RewardsSummary {
  points: number;
  /** Wallet paise one point is worth. */
  pointValue: number;
  minRedeem: number;
  referralCode: string;
  /** Code this customer joined with, if any. */
  referredByCode: string | null;
  /** True while the referral reward waits for the first delivered order. */
  referralPending: boolean;
  /** Friends who joined with this customer's code and got their first order. */
  referralsDone: number;
  /** Referral reward each side gets (paise). */
  referralBonus: number;
  /** Can still type a referral code (no orders yet, none applied). */
  canApplyCode: boolean;
  history: RewardEntry[];
}
export interface RepeatOrderInput {
  repeatId?: string;
  addressId: string;
  storeId: string;
  items: { productId: string; qty: number }[];
  every: RepeatEvery;
  /** Hour of the day (IST, 6–21) the order is placed. */
  hourIst: number;
  payment: RepeatPayment;
}
export interface RepeatOrderRow extends Required<Omit<RepeatOrderInput, 'items'>> {
  repeatId: string;
  items: { productId: string; name: string; qty: number }[];
  addressLabel: string | null;
  active: boolean;
  nextRunMs: number;
  lastRunMs: number | null;
  lastOrderId: string | null;
  lastError: string | null;
}

/* ---------------- stage 5: suppliers, purchase orders, payables, expenses, P&L ---------------- */
export type { ExpenseCategory, ExpenseInput, PnlReport, PoLine, PoLineInput, PoStatus, ReceiveLineInput, SupplierInput, SupplierPayMethod };
export interface SupplierRow {
  supplierId: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  stateCode: string;
  address: string | null;
  openingBalance: number;
  billsTotal: number;
  paidTotal: number;
  /** What the shop owes now (opening + bills − payments). */
  balance: number;
}
export interface PurchaseOrderInput {
  poId?: string;
  storeId: string;
  supplierId: string;
  lines: PoLineInput[];
  expectedMs?: number | null;
  note?: string | null;
}
export interface PurchaseOrderRow {
  poId: string;
  poNo: string;
  storeId: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string | null;
  status: PoStatus;
  lines: PoLine[];
  total: number;
  expectedMs: number | null;
  note: string | null;
  createdMs: number;
}
export interface PoReceiveInput {
  poId: string;
  supplierBillNo: string;
  billDateMs: number;
  items: ReceiveLineInput[];
}
export interface SupplierBillInput {
  supplierId: string;
  billNo: string;
  billDateMs: number;
  /** Bill total, GST included (paise). */
  amount: number;
  /** GST on the bill (input tax credit). */
  taxAmount?: number;
  storeId?: string | null;
  note?: string | null;
}
export interface SupplierBillRow extends Required<Omit<SupplierBillInput, 'note' | 'storeId'>> {
  billId: string;
  supplierName: string;
  poId: string | null;
  poNo: string | null;
  storeId: string | null;
  note: string | null;
}
export interface SupplierPaymentInput {
  supplierId: string;
  amount: number;
  method: SupplierPayMethod;
  reference?: string | null;
  paidMs?: number;
}
export interface SupplierPaymentRow {
  paymentId: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  method: SupplierPayMethod;
  reference: string | null;
  paidMs: number;
}
export interface ExpenseRow extends ExpenseInput {
  expenseId: string;
  storeId: string | null;
  note: string | null;
  gstAmount: number;
}

/* ---------------- stage 6: attendance ---------------- */
export interface AttendanceRow {
  entryId: string;
  uid: string;
  name: string;
  role: string;
  storeId: string;
  inMs: number;
  outMs: number | null;
  inDistanceM: number | null;
  outDistanceM: number | null;
  /** Clocked in or out far from the store. */
  flagged: boolean;
}

/* ---------------- stage 7: integrations (off until keys exist) ---------------- */
export interface IntegrationStatus {
  payments: { mode: string; missing: string[]; testKeys?: boolean };
  payouts: { mode: string; missing: string[] };
  whatsapp: { mode: string; missing: string[] };
  irn: { mode: string; missing: string[] };
  webhookUrl: string | null;
}
export type PayoutDestination = { kind: 'UPI'; vpa: string; name: string } | { kind: 'BANK'; ifsc: string; accountNumber: string; name: string };
export interface PaymentSession {
  status: 'AWAITING' | 'PLACING' | 'PLACED' | 'EXPIRED' | 'REFUNDED' | 'FAILED';
  orderId: string | null;
  error: string | null;
  url: string;
}

export class DataError extends Error {
  constructor(message: string, readonly code?: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = 'DataError';
  }
}
