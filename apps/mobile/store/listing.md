# Store listing — Pansari Express

Copy these into Play Console (Grow → Store presence → Main store listing) and App Store Connect.
Brand name, colours and icons come from `brand.config.json`; for another client run `node scripts/new-client.mjs`.

## English
- **App name (≤30):** Pansari Express
- **Short description (≤80):** Jadibuti, pooja samagri, dry fruits & kirana delivered in Jaipur.
- **Full description:**
  Order from your neighbourhood pansari in Jaipur and get it at your door.
  • Pregnancy and post-delivery herbs (garbh & prasav care), pooja and shaadi samagri, dry fruits and daily kirana
  • Real shop prices with GST bill on every order
  • Pay on delivery, by UPI or card, or from your wallet
  • Track the rider live and share the delivery code only when you get the bag
  • Report a damaged or missing item and get a refund to your wallet
  • Earn points on every order, invite friends, set repeat orders for monthly items
  • Hindi and English
  Shop staff, riders and the shop owner use the same app with their own sign-in.
- **Category:** Shopping · **Tags:** grocery, ayurveda, pooja
- **Contact:** support phone / e-mail from brand.config.json → support

## हिंदी (hi-IN)
- **नाम:** पंसारी एक्सप्रेस
- **छोटा विवरण:** जयपुर में जड़ी-बूटी, पूजा सामग्री, सूखे मेवे और किराना की होम डिलीवरी।
- **पूरा विवरण:** अपने पास की पंसारी दुकान से ऑर्डर करें, सामान घर पर पाएँ। गर्भ और प्रसव देखभाल की जड़ी-बूटियाँ, पूजा और शादी सामग्री, सूखे मेवे, रोज़ का किराना — हर ऑर्डर पर GST बिल, डिलीवरी पर नकद, UPI या कार्ड से भुगतान, राइडर को लाइव देखें, टूटे या कम सामान का रिफ़ंड वॉलेट में, हर ऑर्डर पर पॉइंट।

## Policies (URLs on the live site)
- Privacy policy: https://<your-domain>/privacy/
- Terms: https://<your-domain>/terms/
- Account deletion: https://<your-domain>/account-deletion/

## Play Console — Data safety (answers for this app)
| Data | Collected | Shared | Why | Optional |
|---|---|---|---|---|
| Phone number | Yes | No | Sign-in (OTP), order contact | No |
| Name, address | Yes | With the delivering store only | Delivery | No |
| Precise location | Yes | Customer ↔ rider while an order is on the way | Delivery address, live tracking (riders: background while carrying an order) | Customers: yes |
| Photos | Riders/shop only | No | Delivery photo, KYC documents | — |
| Purchase history | Yes | No | Orders, invoices, returns | No |
| Payment info | No (handled by Razorpay) | — | — | — |
| Device id / push token | Yes | No | Notifications, sign out other devices | Yes |
Data is encrypted in transit; users can request deletion (see the deletion page).
**Background location declaration (riders only):** used only while a rider is on shift and carrying an order, so the customer can see the order on the way; stops when delivered. Shown with a persistent notification.

## App Store — privacy labels
Contact info (phone, name), location (precise), purchases, identifiers (device) — all "linked to the user", "not used for tracking".

## Screenshots
Phone 1080×1920: shop home, product list in Hindi, cart with offers, live tracking, order with GST bill. Use the demo app (Pansari Demo) to take them.
