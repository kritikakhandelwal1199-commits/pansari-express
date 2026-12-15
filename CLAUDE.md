# Pansari Express — handoff for Claude

Owner: **Rahul** (Jaipur; advocate + developer). Address him as Rahul. One dedicated business
(multi-store kirana: jadibuti/pregnancy herbs, pooja, shaadi samagri, dry fruits, home goods) —
NOT a subscription SaaS. Rahul is the super admin; the shop owner is a `seller`.

Live demo (GitHub Pages, demo mode): https://kritikakhandelwal1199-commits.github.io/pansari-express/ (before the
repo transfer it was khandelwalroxy123-gif.github.io/pansari-express/)
Repo: https://github.com/kritikakhandelwal1199-commits/pansari-express (transferred from
khandelwalroxy123-gif; push to `main` → tests + redeploy, ~2 min)

## Spec
Original brief = "MASTER SYSTEM PROMPT: Hyperlocal quick-commerce & offline QR store" (Next.js +
Expo + Firebase + Cloudflare; 6 roles; API-hold mode with mock adapters; 4 phases).

| Phase | Scope | Status |
|---|---|---|
| 1 | Monorepo, Firestore schema/indexes, firestore.rules + storage.rules, Cloudflare Worker (ID-token/App Check verify, HMAC store QR, Turnstile, rate limits, checkout tokens), adapters (Payment/Geo/Auth/GST + PDFs), role + QR-session functions | DONE |
| 2 | Seller portal, POS counter, walk-in QR storefront, FEFO stock + ledger, product-wise CGST/SGST/IGST billing, invoices + GSTR-1 summary | DONE |
| 3 | Customer web `/shop` + Expo app `apps/mobile`: OTP login, addresses, zone check, delivery fee, UPI/card(mock)/wallet/COD, tracking + delivery OTP, invoice at dispatch, wallet refunds; seller `/seller/orders` + `/seller/support`; chatbot (shared/support/chatbot.ts) on all surfaces → tickets | DONE |
| 4c | Rider payouts (owner records UPI/bank/cash payout → earnings down), proof-of-delivery photo (rider, viewable by customer + store), live rider tracking (rider app pings every 30 s while carrying; customer/store see distance + ETA + mini map; demo estimates position along the route), hygiene checklists (daily / cool storage °C / pest / expiry sweep; staff submit, compliance reviews, "no check today" list) — web + phone | DONE |
| 4b | Native phone screens for every role (owner, staff picker with camera scan, rider, compliance, admin) | DONE (demo mode) |
| 5 | Khata/udhaar (khata_accounts + khata_entries, POS "Khata" payment inside commitSale's transaction, limit check, payments, WhatsApp reminder via wa.me link, customer sees own khata by phone), owner dashboard (7-day sales, month vs last month, best sellers, khata due; phone "Today" tab), GSTR-1 JSON export (offline-tool shape), buy-again (web + phone), WhatsApp order-update links; security: PAYMENTS_MODE=off on live (COD only, no free top-ups; clients hide UPI/card via `onlinePayments`), owner phone out of repo, CodeQL + gitleaks + Dependabot | DONE (Dec 2026) |
| 7 (Dec 2026, "complete all these") | S1 per-client branding (brand.config.json → scripts/apply-brand.mjs; new client = scripts/new-client.mjs, feature flags featureOn()); S2 returns + partial refunds (48 h, wallet refund + GST credit note netted in GSTR-1, optional restock); S3 loyalty points (1/₹100, redeem to wallet, clawback on refunds), referral (₹50 each on first delivery), wishlist, back-in-stock alerts, similar items, repeat orders (scheduled runRepeatOrders); S4 Hindi UI (shared/i18n dictionary + patterns; web DOM translator components/lang.tsx, phone Text/TextInput in components/text.tsx, हिं/EN switch); S5 suppliers/payables, purchase orders (WhatsApp send, part/full receive → FEFO batches + supplier bill), supplier payments, expenses, P&L (COGS from batch cost), Excel (own xlsx writer) + Tally XML exports, e-way bill JSON; S6 offline POS (catalogue cache + outbox, idempotent clientRef via sale_refs), weighing scale (Web Serial + weighed-label EAN-13), barcode labels (/seller/labels), attendance (GPS-checked clock in/out, owner register), rider background location (expo-task-manager); S7 integrations OFF until keys: Razorpay payment links + webhook, RazorpayX payouts, WhatsApp Cloud API, GSP IRN, store release workflow + listing + policy pages — docs/INTEGRATIONS.md | DONE (web + phone + functions + rules) |
| 6 | Zepto/Blinkit round: festival banners + once-a-day popup (owner one-tap themes, on/off switch, auto-hide after end date), festival sale prices (percent off products/category, struck-through on shop, billed on GST invoice), coupons (flat/%/free delivery, min order, first order, per-user + total limits, hidden codes), cart quote from the server (quoteOrder), rider tips (not on invoice, go to rider earnings; COD cash includes tip), store hours + 1-hour delivery slots, ratings (order + rider, tags) with owner Ratings page, notifications (bell inbox on every app + FCM push to phones/browsers), devices (sign out one / everywhere), login history for the owner, staff idle sign-out (30 min), OTP resend timer + limits, Hinglish search (kaju=cashew…) | DONE (Dec 2026, web + phone) |
| 4 | `/admin` (people & roles by phone, zones editor + SVG map + address check, GST/HSN master that re-rates products, listing review, audit log), `/staff` picker app (bin-sorted pick list with FEFO batch numbers, barcode/camera tick, rider assign, receive stock, shelf count), `/rider` app (KYC upload, shift, collect → start → deliver with code, COD cash + earnings), `/compliance` (KYC review, listing review, batch/whole-product recalls, audit); seller `/seller/riders` (receive COD cash) + `/seller/kyc` | DONE (web, phone-first) |

## Layout
```
packages/client     DataClient interface (types.ts) + DemoDataClient (demo.ts) + FirebaseDataClient (firebase.ts, import
                    '@pansari/client/firebase'; options makeAuth + verifier let the phone app plug in RN persistence
                    and a WebView reCAPTCHA); source-only package used by web + mobile
packages/shared     ops/riders.ts (assign/step/COD/KYC roll-up), ops/picking.ts (pick list, scan match, count variance),
                    ops/extras.ts (planPayout, checkPod, trackEstimate/simulateRiderPosition/validPing, HYGIENE_QUESTIONS/
                    validateHygiene/missingDailyChecks); ops/compliance.ts (planRecall, recalledInOrder, HSN validate/resolve/re-rate, zone validate);
                    types/schema (COL), roles/claims, GST engine, GSTIN check, invoice no. (FY, ≤16 chars),
                    amount in words, geo, HMAC tokens, edge signing, stock planners (planSale/planInward/
                    planAdjust, FEFO), GSTR-1 summary, demo seed data (incl. DEMO_ZONES),
                    orders/online.ts (status machine, delivery fee SAC 996813 @18%, cancel→restock, COD/wallet rules, OTP hash),
                    support/chatbot.ts (Hinglish intent engine → actions)
services/adapters   PaymentAdapter, GeoAdapter, AuthAdapter (+ firebase-auth), GstAdapter (INV-01, IRN, PDFs)
edge/worker         Cloudflare Worker routes: /v1/qr/resolve|sign|session, /v1/checkout/token|redeem
functions           v2: setUserRole, completeGuestUpgrade, qrSessionClaim, upsertProduct, reviewProduct,
                    setStorePrice, inwardStock, adjustStock, commitSale, getInvoicePdf, bootstrapBusiness,
                    placeOrder, cancelOrder, advanceOrder, topUpWallet, createSupportTicket, setTicketStatus,
                    audit triggers; Phase 4 in src/ops/phase4.ts: listUsers, saveZone, upsertHsn, saveRiderProfile,
                    setRiderShift, assignRider, receiveCodCash, onKycUploaded (trigger), reviewKyc, createRecall,
                    completeRecall; setUserRole also takes {phone, displayName, homeStoreId}; advanceOrder has the
                    rider branch; src/ops/extras.ts: payRider, attachPod, trackRider. build.mjs → functions/deploy/ (clean package for Google build)
apps/web            Next.js 16 static export: /, /login, /shop (+/cart, /orders, /orders/view?id=, /account),
                    /seller/* (incl. /orders, /support, /riders, /kyc), /pos, /store?s=<id>&token=,
                    /admin/*, /compliance/*, /staff (+/pick?id=, /receive, /count), /rider (+/cash, /kyc)
                    components/portal.tsx (PortalShell, `narrow` = phone app), components/phase4.tsx (KycUploader,
                    KycReviewQueue, ListingReview, AuditTable, RiderPicker), components/staff.tsx (ProductFinder)
                    lib/data: types/demo/firebase re-export @pansari/client; /recaptcha page = human check for the
                    phone app's OTP (posts the token to the WebView)
apps/mobile         Expo SDK 58 + Expo Router + NativeWind app for EVERY role: customer tabs at /, /owner, /staff
                    (+ /pick/[id]), /rider, /compliance, /admin; login lands by role (lib/roles.ts); shared bits in
                    components/role.tsx (RoleGate, StoreProvider, Picker sheet, Scanner, KycUploader, pickPhoto),
                    components/ops.tsx (RiderPicker, ProductFinder), components/review.tsx (KYC queue, listings,
                    audit). eas.json: preview (demo APK) / live / production. NOT a root workspace (own lockfile,
                    file: links to packages); metro.config.js watches packages + forces tslib ES build (pdf-lib);
                    lib/polyfills.ts = Web Crypto for Hermes. lib/live.tsx: EXPO_PUBLIC_DATA_MODE=firebase → same
                    FirebaseDataClient (firebase JS SDK, AsyncStorage persistence, RecaptchaHost WebView →
                    <EXPO_PUBLIC_WEB_URL>/recaptcha/). deploy.ps1 writes apps/mobile/.env; root .easignore uploads it.
firebase/tests      rules tests (need Firestore emulator + Java)
preview/web         single-file artifact build of apps/web (in-memory router shims)
deploy.ps1/.cmd     Windows full deploy (Blaze): Firebase project, secrets, worker, hosting, functions
.github/workflows   pages.yml (demo → GitHub Pages), rules.yml (rules tests on emulators), firebase-free.yml (Spark: rules+indexes+hosting),
                    android-apk.yml (expo prebuild + gradle on GitHub runners → APKs on release `android-latest`)
```

## Key decisions (keep them)
- Roles only in custom claims; rules + functions + worker never trust Firestore role fields.
- Price/GST/stock/orders/invoices are server-written only. `commitSale` = one transaction
  (FEFO batches, ledger, order, invoice, FY counter, cart CONSUMED). Price ≤ MRP enforced.
- GST slab comes from `hsn_master`, never from client. Counter/QR sales are intra-state (POS = store);
  online uses delivery state. IRN only for B2B (mock, local key); B2C gets UPI dynamic QR.
- Walk-in guest = anonymous user + claims `{role:'temp_qr_guest', scopedStoreId, qrExp}` (2 h).
  Carts in Firestore `temp_carts` (TTL), not KV (KV free tier 1k writes/day); KV only replays guard.
- Guests never read batch docs (purchase price); they see `nearestExpiry`/`nextBatchNumber`.
- Operator queries must filter `vendorId` (+ `storeId`) so rules can prove access.
- Money = integer paise everywhere. All UI copy plain, sentence case.
- API hold: payments/IRN/Turnstile are mocks; guest in-app pay uses `simulateOutcome`.
- Online orders: stock reserved FEFO at placeOrder; prices + GST frozen in `computationJson`; invoice
  number issued only at dispatch (OUT_FOR_DELIVERY) so cancels before dispatch need no credit note.
  Customer cancels until ACCEPTED; operator until PACKED. Paid → refund to wallet instantly.
  Delivery OTP: hash on order, plain copy in `order_secrets/{orderId}` (customer-readable only).
- Public reads: approved products + listed store_inventory rows (browse before login). Tickets are
  created only via the createSupportTicket function (it routes vendorId/storeId).
- Riders (Phase 4): rider role has no vendor/store claims; `riders/{uid}` holds `homeStoreId` + `vendorId`
  (set by setUserRole, required for riders). Store assigns a rider ACCEPTED..PACKED (verified, on shift,
  ≤3 orders, COD cash ≤ ₹5,000). Rider steps via advanceOrder: PACKED→HANDED_TO_RIDER (invoice issued here)
  →OUT_FOR_DELIVERY→DELIVERED (OTP). Once the rider has the bag the store can't move it. Store-delivery
  without a rider still works (PACKED→OUT_FOR_DELIVERY). COD cash → `rider_cash_ledger` COLLECT; store confirms
  DEPOSIT via receiveCodCash. Flat ₹30/drop into earningsBalance (payouts not built).
- KYC: rider = DL + RC + masked Aadhaar (uploader must tick "masked"; rules enforce maskedConfirmed);
  vendor = GSTIN cert + FSSAI + PAN + cancelled cheque. Newest upload per type counts (rollupKyc).
  Not VERIFIED → rider forced off shift. Rules block going off shift while carrying orders.
- Recalls: planRecall sets matching batches qty 0 + recalled, RECALL_REMOVAL ledger, whole-product recall
  also unpublishes (RECALLED; reviewProduct refuses to re-approve). Dispatch is blocked for orders holding a
  recalled batch (store must cancel → restock goes into the recalled batch, not on hand).
- Extras: payouts are records only (API hold — no payout provider); `payouts` written by payRider. POD photo at
  storage pod/{riderUid}/{orderId}/…, linked by attachPod (order.podPath); storage rule reads the order via
  firestore.get so customer + store staff can view (deploy grants the storage agent Firestore read). Rider location
  = direct write to riders/{uid}.lastLocation (rules allow); customers read it only through trackRider. Hygiene
  checks = direct Firestore writes to compliance_checks (rules validate keys/kind); compliance updates review fields.
- First-time setup (bootstrapBusiness, BOOTSTRAP_PHONE = $OwnerPhone in deploy.ps1) makes the caller
  super_admin (Rahul); he adds the shop owner etc. in Admin → People & roles. deploy-state.json holds
  secrets — gitignored + easignored.
- Delivery area = all of Jaipur: DEMO_ZONES Z1 north (S1) / Z2 south (S2) split at lat 26.88 inside JAIPUR_BOUNDS;
  JAIPUR_MAX_DELIVERY_METERS 15 km (demo, live client, placeOrder). Outside example: 305001 Ajmer.
- Maps: components/map.tsx = Leaflet + OSM tiles (no key, browser-only dynamic import, CSS pins). Used by
  RiderTracker, admin zones (click map to check delivery), and /seller/map (Delivery map: open orders + riders).
- Demo history: DemoDataClient.ensureHistory() runs real demo flows once per browser (state.historyV1) and
  spreads timestamps over 3 days (delivered rider/store orders, COD hand-in, payout, refund, B2B bill, ticket,
  hygiene, one order on the road now, new orders waiting). DataProvider awaits it in demo mode only.
- Live pitch data: scripts/seed-live-demo.mjs (test phone logins 99999 0000x / 123456 + real flows). Rahul must
  run it himself in Cloud Shell (fixed-code logins are an access decision); remove with --remove-demo.
  RAN on live 26 Nov 2026 with Rahul's go-ahead: 8 demo logins +9199999 0000[1-8] / 123456 are ACTIVE — remove
  them before real customers with scripts/clean-live-demo.mjs (dry run by default; --confirm removes the demo logins
  AND all shop activity, keeps business/stores/zones/HSN/real people; --catalogue also drops sample products). The demo
  team list lives in scripts/demo-team.mjs. Also removes demo PIN sign-in records (auth_pins/auth_devices/auth_codes);
  --remove-demo now disables the demo accounts so a saved PIN cannot sign them in. Tested on emulators 13 Dec 2026; NOT yet run on live. Rahul's number is super_admin (bootstrap flag set).
- Product images: original SVG drawings (no web photos) generated by scripts/gen-product-art.py →
  packages/client/src/productArt.ts (PRODUCT_ART, productArt(), productArtUrl()); web <img data:>, mobile SvgXml.
- Android APKs: .github/workflows/android-apk.yml, matrix demo/live; settings from apps/mobile/build-env/*.env
  exported as env vars (a .env file makes Expo log lines that break autolinking JSON); app.config.js gives the demo
  build its own package (in.pansari.express.demo, "Pansari Demo"). Debug-signed for sideloading. Maven Central can
  429 — re-run failed jobs. Download: github.com/kritikakhandelwal1199-commits/pansari-express/releases/tag/android-latest
- iOS apps: .github/workflows/ios-ipa.yml (macos-15-intel, newest Xcode 26 = 26.3; arm64/macos-26 runners sat queued).
  Unsigned build (CODE_SIGNING_ALLOWED=NO) → pansari-demo.ipa / pansari-express-live.ipa on release `ios-latest`; Rahul
  signs them himself with Sideloadly + his Apple ID (free ID = 7-day re-sign). apps/mobile/scripts/patch-expo-jsi.py
  fixes the one expo-modules-jsi 58 line Xcode 26.3 rejects ("sending 'slot' risks causing data races"); drop it when
  runners get Xcode 26.4. Swift 5 mode is NOT a fix (other errors).
- Phase 5 khata: shared/ops/khata.ts (normalisePhone, khataAccountId = vendorId_mobile10, planKhataCharge/Payment,
  reminder text, whatsappLink); functions/src/ops/khata.ts (saveKhataAccount, recordKhataPayment, readKhataForSale/
  writeKhataCharge used by commitSale — read before writes); order payment status PENDING for KHATA. Rules: shop
  (seller/staff of vendor) + super + customer whose token phone_number == doc.phone read; nobody writes. Indexes:
  khata_entries (vendorId, accountId, at desc) and (phone, at desc). Demo seeds 4 accounts in migrate() (Priya has one).
- Payments: live functions run PAYMENTS_MODE=off (deploy-cloudshell default); FirebaseDataClient.onlinePayments is true
  only with paymentsMode 'mock' (NEXT_PUBLIC_/EXPO_PUBLIC_PAYMENTS_MODE). Demo client is always true.
- Owner phone is NOT in the repo: deploy-cloudshell.sh takes it once as arg 2 and keeps OWNER_PHONE in
  ~/.pansari-<project>.env; seed-live-demo.mjs reads it from there (or OWNER_PHONE env).
- HSN master edits re-rate products by most specific match (8→6→4 digits); frozen online orders keep
  their computation. Zones/HSN written by callables; the audit triggers skip service-account writes.

- Phase 6: shared ops/promo.ts (banners, dailyPopup/markPopupSeen by IST day, sales, coupons, allocateDiscount),
  ops/delivery.ts (store hours, deliverySlots, checkOrderTiming — hours enforced only once the owner sets them),
  ops/feedback.ts (tips TIP_MAX ₹200, ratings), ops/notify.ts (message texts; no delivery code in push), ops/session.ts
  (OTP limits, device labels, idle sign-out), ops/search.ts (Hinglish synonyms), orders/checkout.ts priceOnlineOrder =
  the ONE pricing path (demo + placeOrder + quoteOrder). planSale takes priceOverrides (sale) + lineDiscounts (coupon,
  invoice discount). Functions in src/ops/phase6.ts (savePromo, setPromoActive, deletePromo, setStoreHours, rateOrder,
  registerDevice, signOutDevice, onOrderNotify/onKycNotify triggers + FCM). Collections banners, sales, coupons
  (id vendorId_CODE), coupon_uses, ratings, notifications (expireAt for TTL), users/{uid}/devices, push_tokens.
  Login audit = audit_logs action auth.login with vendorId (owner can read). Web push needs NEXT_PUBLIC_FCM_VAPID_KEY
  (FCM_VAPID_KEY in ~/.pansari-<project>.env); Android push needs the GOOGLE_SERVICES_JSON repo secret (live APK);
  iOS push needs a paid Apple developer account (not available with a free Apple ID).

## PIN sign-in (Dec 2026, "make cost as low as it can")
- Sign-up = phone OTP (1 SMS) → email verified by link (verifyBeforeUpdateEmail, free) → 4-digit PIN. Every day = PIN
  (no SMS). Forgot PIN / new device = email sign-in link (free) or OTP, then new PIN (or existing PIN to trust the device).
- Rules: shared/ops/pin.ts (pinProblem, nextSetupStep, TrustedProfile). Server: functions/src/ops/pin.ts — pinStatus,
  setPin, trustDevice, pinLogin, createLoginCode, redeemLoginCode; scrypt PIN hash in auth_pins, device secret hash in
  auth_devices/{uid}_{deviceId}, email-link codes in auth_codes (all closed by rules). PIN works only with the device
  secret the server issued to that browser/phone (kept in localStorage / AsyncStorage key px-trusted-v1); 5 wrong
  PINs lock it. pinLogin / redeemLoginCode return createCustomToken → signInWithCustomToken (needs the runtime SA to
  have Service Account Token Creator on itself — deploy-cloudshell.sh grants it, and turns on Email link sign-in via
  the Identity Toolkit admin API + a daily Firestore backup, 7 days kept).
- Email link opens web /auth/email/: same browser → continues to /login?setup=1; other browser/phone → shows a
  6-digit code to type in the app (phone app never needs deep links).
- Idle (staff 30 min) and "opened again after a break" now LOCK (sign out + PIN screen) instead of needing an OTP.
  SessionGuard (web + phone) sends accounts missing email/PIN to /login?setup=1.
- Demo: team accounts come ready (email verified, PIN 2580, browser trusted); new numbers go through the full flow;
  email codes are shown on screen. seed-live-demo.mjs gives test logins a verified <key>.demo@example.com email.

## Run / verify
```bash
npm ci
npm run build -w @pansari/shared && npm run build -w @pansari/adapters
npm test            # 183 tests (shared 112, adapters 13, worker 8, functions 7, web flows 43)
npm run typecheck
npm run dev -w @pansari/web     # NEXT_PUBLIC_DATA_MODE=demo by default; OTP 123456
npm run test:rules              # needs Java; emulator download may be blocked in sandboxes
```
GitHub Pages build uses `NEXT_PUBLIC_BASE_PATH=/pansari-express`; use `toAppPath()` for in-app links
built from absolute URLs. After UI changes, a Playwright walkthrough (owner login → receive stock →
POS B2B bill → store QR → guest cart → checkout QR → POS redeem → second redeem blocked → guest bill)
is the best check. Phase 3 flow: /shop guest → login "Customer · Priya" → COD order → owner /seller/orders
accept → pack → send out (invoice) → deliver with OTP → customer sees invoice; wallet order → cancel → refund.
Phase 4 flow (demo accounts on /login, each lands in its own app): Rider · Vikram → Go on shift; Customer
· Priya → COD order; Picker · Sunita (/staff) → Accept → assign Vikram → scan 8901234500048 + tick → packed;
Vikram → collected → start → deliver with code; Shop owner → Riders & cash → receive cash; Rider · Arjun
→ upload 3 docs (tick masked); Compliance · Meera → verify, recall DH-2609; Super admin → add rider by
phone, new zone, HSN 0802 → 5%. Script used: Python Playwright against `next build` output served at
/pansari-express (0 console errors on 25 Nov 2026).
Mobile: `cd apps/mobile && npx tsc --noEmit && EXPO_OFFLINE=1 npx expo export --platform android` (also
`--platform web` + serve dist-web to click through it in a browser). `npx expo install` needs EXPO_OFFLINE=1 in sandboxes.

## Gotchas learned
- `.gitignore` once had `lib/` and hid `apps/web/lib` + `functions/src/lib` — keep it `functions/lib/`.
- Next app-router `layout.tsx`/`page.tsx` must not export extra symbols (shared bits live in components/).
- Windows PowerShell 5.1: keep .ps1 ASCII, call interactive CLIs (firebase/wrangler login) directly.
- LIVE since 26 Nov 2026: Firebase project `pansari-express` (Blaze, UPI autopay,
  ₹100 budget alert), https://pansari-express.web.app — 35 functions in asia-south1, Phone + Anonymous auth,
  SMS region = India only, Storage bucket pansari-express.firebasestorage.app (US-EAST1 no-cost tier).
  Deployed from Google Cloud Shell with scripts/deploy-cloudshell.sh (secrets in ~/.pansari-pansari-express.env there).
  Redeploy: Cloud Shell → cd ~/pansari-express && git pull && npx firebase deploy --only functions,hosting --force.
  Cloudflare worker LIVE since 26 Nov 2026: https://pansari-edge.kritikakhandelwal1199.workers.dev (KV EPHEMERAL, secrets =
  same QR key/edge secret as functions). Deploy/redeploy: Cloud Shell, `export CLOUDFLARE_API_TOKEN=...` (Rahul's token
  "pansari-worker-deploy"; wrangler OAuth login can't finish in Cloud Shell) then bash scripts/deploy-edge-cloudshell.sh
  pansari-express (writes edge/worker/wrangler.live.toml, saves EDGE_URL in ~/.pansari-pansari-express.env, rebuilds +
  redeploys hosting). Verified live: signed posters → guest session → checkout QR → POS redeem → invoice → replay blocked.
- Region gotcha: setGlobalOptions must run before any function module loads → functions/src/lib/options.ts is
  the FIRST import in index.ts (ESM `export … from` is hoisted; it once sent 20 functions to us-central1).
- Demo state key stays `pansari-demo-v3`; `migrate()` in demo.ts fills Phase 4 fields into older saved
  states — add new fields there (and to seed) rather than bumping the key.
- Rules tests run in CI (.github/workflows/rules.yml, Java + emulators) on every rules/test change —
  23/23 green on 25 Nov 2026. Listed store_inventory rows are public by design; tests check unlisted rows.

## Stage 7 notes (keep)
- Brand: never hard-code the shop name/colours — BRAND from @pansari/shared (generated src/brand.ts) and featureOn(flag).
- Hindi: add new UI strings to packages/shared/src/i18n/hi.ts (key = exact English). Phone screens must import
  Text/TextInput from '@/components/text' (not react-native). Mark untranslatable web areas data-no-translate.
- Money collections server-written: returns, credit_notes (CN counter `${vendorId}_${fy}_CN`), rewards, repeat_orders,
  suppliers (billsTotal/paidTotal running), purchase_orders (counter `_PO`), supplier_bills, supplier_payments, expenses,
  attendance, sale_refs, payment_sessions, webhook_events. Wishlist (users/{uid}/wishlist) + stock_alerts are client-written
  with shape rules.
- placeOrderFor(c, req, phone, source) is the one order-placing path (customer, repeat orders, payment webhook). The
  public placeOrder strips `paid`; only razorpayWebhook → settleSession passes it.
- Integrations read modes from functions/deploy/.env (PAYMENTS_MODE off|mock|razorpay, PAYOUTS_MODE off|razorpayx,
  WHATSAPP_MODE off|cloud, IRN_MODE mock|gsp) and secrets from Secret Manager (placeholder "unset" created by deploy).
- Scheduled functions: runRepeatOrders (15 min), expirePaymentSessions (30 min).

## Claude Code plugins (Dec 2026)
`.claude/settings.json` registers the project plugins; Claude Code asks to install them when the repo is trusted.
Official: claude-code-setup, security-guidance, code-review, frontend-design, context7, expo, playwright.
Vendor marketplaces: firebase@firebase (firebase/agent-skills), cloudflare@cloudflare (cloudflare/skills),
egm@egm (google/elephant-goldfish-model — use for big designs, costs extra usage per review).
Not used on purpose: Agent Reach (cookie scraping), Ponytail. Keep the list short: each plugin costs context.

## Next step
Phase 4 is done on the web (phone-first pages work in a phone browser). Remaining:
1. (done) Rules tests run in GitHub Actions (rules.yml) — all 23 pass.
2. (done) Native Expo screens for every role. Mobile click-through: `expo export --platform web`, serve
   with an SPA fallback, Playwright at 390×844 (rider on shift → Priya COD → Sunita accept/assign/pick
   → Vikram collect/start/deliver → owner receives cash) — 0 errors on 25 Nov 2026.
3. (done) Live mode for the phone app (firebase JS SDK + WebView reCAPTCHA) and EAS profiles. Not yet
   tried against a real project — first live APK build is in docs/GO-LIVE.md step 4.
4. (done) Payouts, POD photo, live rider tracking, hygiene checklists — web + phone. Next ideas: payout
   provider (RazorpayX) when APIs are unlocked; background location (expo-task-manager) for riders.
5. (done) Firebase deployed + Cloudflare worker deployed. Remaining: add real people; live APK (eas build --profile live, needs apps/mobile/.env from Cloud Shell).
