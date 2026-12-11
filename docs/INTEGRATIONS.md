# Integrations — built in, switched off until the accounts exist

Everything below is already in the code and deployed. Each one stays **off** (or in test mode) until you
create the account, put its keys in Cloud Shell and redeploy the functions. Owners can see what is on at
**Seller portal → Integrations**.

All commands run in **Google Cloud Shell** in `~/pansari-express`. Settings live in
`~/.pansari-pansari-express.env` (never in the repo). After changing anything:

```bash
cd ~/pansari-express && git pull
bash scripts/deploy-cloudshell.sh pansari-express        # rewrites functions/deploy/.env and redeploys
```

Secrets are stored in Google Secret Manager. They start as the placeholder `unset`; set a real one with
`npx firebase functions:secrets:set NAME --project pansari-express` (paste the value when asked).

---

## 1. Online payment — Razorpay (UPI, cards, netbanking)

**You need:** Razorpay account with KYC (business PAN, bank account, GSTIN, website with policy pages —
use `/privacy/`, `/terms/`, `/account-deletion/` on your site).

1. Razorpay Dashboard → Account & Settings → API keys → generate (start with **Test mode**).
2. Dashboard → Webhooks → Add: URL from Seller portal → Integrations (looks like
   `https://asia-south1-pansari-express.cloudfunctions.net/razorpayWebhook`), secret = any long random text,
   events: `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, `payout.processed`,
   `payout.failed`, `payout.reversed`.
3. Cloud Shell:
   ```bash
   echo 'PAYMENTS_MODE=razorpay' >> ~/.pansari-pansari-express.env
   echo 'RAZORPAY_KEY_ID=rzp_test_xxxxxxxx' >> ~/.pansari-pansari-express.env
   npx firebase functions:secrets:set RAZORPAY_KEY_SECRET --project pansari-express
   npx firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET --project pansari-express
   bash scripts/deploy-cloudshell.sh pansari-express
   ```
4. Phone app: rebuild the live APK (Actions → Android APKs) so it gets `EXPO_PUBLIC_PAYMENTS_MODE=razorpay`
   (copy the value into `apps/mobile/build-env/live.env`).

**How it works:** cart → Razorpay payment page → when the money arrives the webhook places the order with the
same checks as cash orders. If the order can no longer be placed (stock gone, prices changed) the payment is
refunded automatically and the customer sees why. Unpaid sessions expire after 45 minutes.
Switch to live keys (`rzp_live_…`) when tested. Fees: Razorpay charges per transaction (UPI ~0%, cards ~2%).

## 2. Rider payouts — RazorpayX

**You need:** a RazorpayX current account (separate KYC in Razorpay) with balance.

```bash
echo 'PAYOUTS_MODE=razorpayx' >> ~/.pansari-pansari-express.env
echo 'RAZORPAYX_ACCOUNT=2323230012345678' >> ~/.pansari-pansari-express.env   # Banking → account number
bash scripts/deploy-cloudshell.sh pansari-express
```
Uses the same API keys and webhook as payments. Riders page → Pay rider → tick **Send it now by RazorpayX** →
UPI id or IFSC + account. The UTR fills in when RazorpayX confirms; a failed or reversed payout goes back to the
rider's unpaid earnings.

## 3. WhatsApp Business (Meta Cloud API)

**You need:** Meta Business verification, a phone number added to WhatsApp Cloud API (not used on a normal
WhatsApp app), a **permanent** system-user token, and two templates approved in WhatsApp Manager:

| Template name | Category | Body |
|---|---|---|
| `order_update` | Utility | `{{1}}: {{2}}` |
| `khata_reminder` | Utility | `Namaste {{1}}, {{2}} is due at {{3}}. Please pay at the counter or by UPI. Thank you.` |

```bash
echo 'WHATSAPP_MODE=cloud' >> ~/.pansari-pansari-express.env
echo 'WHATSAPP_PHONE_ID=123456789012345' >> ~/.pansari-pansari-express.env   # WhatsApp Manager → phone number id
echo 'WHATSAPP_LANG=en' >> ~/.pansari-pansari-express.env                    # or hi if you approved Hindi templates
npx firebase functions:secrets:set WHATSAPP_TOKEN --project pansari-express
bash scripts/deploy-cloudshell.sh pansari-express
```
Then customers get order updates on WhatsApp, and the khata **WhatsApp** button sends from the shop's number
(when off, it opens WhatsApp with the reminder text, as before).

## 4. E-invoice IRN — GST Suvidha Provider

Only needed when turnover crosses the e-invoice limit (₹5 crore). Until then B2B bills show a test IRN marked
"test mode", or switch IRN off for real bills by keeping `IRN_MODE=mock` (the bill is still a valid tax invoice).

```bash
echo 'IRN_MODE=gsp' >> ~/.pansari-pansari-express.env
echo 'GSP_BASE_URL=https://<your-gsp>/einvoice/v1' >> ~/.pansari-pansari-express.env
echo 'GSP_GSTIN=08XXXXXXXXXXXZX' >> ~/.pansari-pansari-express.env
echo 'GSP_USERNAME=<e-invoice API user>' >> ~/.pansari-pansari-express.env
npx firebase functions:secrets:set GSP_CLIENT_ID --project pansari-express
npx firebase functions:secrets:set GSP_CLIENT_SECRET --project pansari-express
npx firebase functions:secrets:set GSP_PASSWORD --project pansari-express
bash scripts/deploy-cloudshell.sh pansari-express
```
Create the API user on einvoice1.gst.gov.in → API registration → through GSP. If your GSP names its endpoints
differently, change `paths` in `services/adapters/src/live/gsp.ts`. A failed IRN is saved on the invoice
(`irnError`) and can be retried by support.

## 5. Push notifications

- **Android app:** Firebase console → Project settings → add Android app `in.pansari.express` → download
  `google-services.json` → GitHub repo → Settings → Secrets → `GOOGLE_SERVICES_JSON` (paste the file) →
  rebuild the live APK.
- **Browsers:** Firebase console → Cloud Messaging → Web Push certificates → Generate → add
  `FCM_VAPID_KEY=<key>` to `~/.pansari-pansari-express.env` → redeploy.
- **iPhone:** needs a paid Apple Developer account (APNs key uploaded in Firebase). Not possible with a free ID.

## 6. Play Store / App Store

- Store text, Hindi listing, data-safety answers and screenshots list: `apps/mobile/store/listing.md`.
- Policy pages are live at `/privacy/`, `/terms/`, `/account-deletion/`; "Delete my account" is in the app.
- Version and build number: `brand.config.json → app.version / app.build` (raise `build` for every upload).
- **Android:** Play Console developer account (one-time US$25) → create app → Setup → API access → service account
  with "Release manager" → JSON key → GitHub secret `PLAY_SERVICE_ACCOUNT_JSON`. Expo account → access token →
  GitHub secret `EXPO_TOKEN`. Then Actions → **Store release** → platform `android`, submit ✓ → it lands in the
  internal testing track as a draft; promote it in Play Console.
- **iOS:** Apple Developer Program (US$99/year) → App Store Connect → new app → put its id and team id in
  `apps/mobile/eas.json → submit.production.ios`, run `npx eas-cli credentials` once from a computer to sign in,
  then Store release with platform `ios`.
- Background location (riders) needs the Play "location permissions" declaration — the text is in listing.md.
