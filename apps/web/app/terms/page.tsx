import { BRAND } from '@pansari/shared';
import { PolicyPage } from '@/components/policy';

export const metadata = { title: `Terms · ${BRAND.name}` };

export default function Terms() {
  return (
    <PolicyPage title="Terms of use" updated="11 December 2026">
      <p>By ordering from {BRAND.name} you agree to these terms.</p>
      <h2>Orders and prices</h2>
      <ul>
        <li>Prices include GST and are confirmed when you place the order. A GST invoice is issued when the order leaves the store.</li>
        <li>Delivery is within our delivery area in {BRAND.city}. Delivery fees and minimum order value are shown in the cart.</li>
        <li>Share the 4-digit delivery code only when you receive your bag.</li>
      </ul>
      <h2>Cancellations, returns and refunds</h2>
      <ul>
        <li>You can cancel until the store accepts the order. Paid orders are refunded to your {BRAND.walletName} at once.</li>
        <li>Damaged, missing, wrong or expired items can be reported within 48 hours of delivery from the order page. Approved returns are refunded to the wallet with a GST credit note.</li>
        <li>Online payments that could not become an order are refunded to the same account by the payment partner (usually 5–7 working days).</li>
      </ul>
      <h2>Wallet, points and referrals</h2>
      <ul>
        <li>Wallet money can be used for orders; it is not interest-bearing and is not transferable.</li>
        <li>Points (1 per ₹100 on delivered orders) can be added to the wallet; points on returned items are taken back. Referral rewards are paid once per new customer after their first delivered order.</li>
      </ul>
      <h2>Herbal and pregnancy products</h2>
      <p>Jadibuti and pregnancy / post-delivery herbs are traditional products. Use them as advised by your doctor or vaidya; they are not medicines.</p>
      <h2>Contact</h2>
      <p>Use Help in the app for any problem with an order.</p>
    </PolicyPage>
  );
}
