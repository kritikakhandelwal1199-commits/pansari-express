import { BRAND } from '@pansari/shared';
import { PolicyPage } from '@/components/policy';

export const metadata = { title: `Privacy policy · ${BRAND.name}` };

export default function Privacy() {
  return (
    <PolicyPage title="Privacy policy" updated="11 December 2026">
      <p>{BRAND.name} (“we”) runs the shop app and website for our stores in {BRAND.city}. This explains what we collect and why, under India’s Digital Personal Data Protection Act, 2023.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Your mobile number, to sign you in with a one-time code and to contact you about orders.</li>
        <li>Your name and delivery addresses, and the location you choose for delivery.</li>
        <li>Your orders, bills, returns, wallet, points and khata (credit) entries.</li>
        <li>For riders: location while on shift and carrying an order (also in the background), delivery photos and KYC documents (driving licence, RC, masked Aadhaar).</li>
        <li>For staff and riders: attendance times and the location when clocking in or out.</li>
        <li>Device name and a notification token, so we can send order updates and let you sign out other devices.</li>
      </ul>
      <h2>What we do not collect</h2>
      <ul>
        <li>Card or bank details — online payments are handled by our payment partner (Razorpay) on their page.</li>
        <li>Full Aadhaar numbers — riders upload a masked copy only.</li>
      </ul>
      <h2>Who sees it</h2>
      <ul>
        <li>The store that delivers your order and its rider see your name, phone and address for that order.</li>
        <li>You see the rider’s location only while your order is on the way.</li>
        <li>Service providers who run the app for us: Google Firebase (hosting, database, sign-in, notifications), Cloudflare (store QR), Razorpay (payments) and Meta WhatsApp (messages), each only for that purpose.</li>
        <li>Tax authorities, as GST law requires, for invoices.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>Invoices and tax records are kept for 8 years as GST law requires. Other account data is kept while your account is active and deleted within 30 days of a deletion request.</p>
      <h2>Your choices</h2>
      <ul>
        <li>Correct your name and addresses in Account.</li>
        <li>Turn off location or notifications in your phone settings (delivery tracking will stop working).</li>
        <li>Ask for your data or delete your account — see <a className="text-kum underline" href="/account-deletion/">account deletion</a>.</li>
      </ul>
      <h2>Security</h2>
      <p>Data is encrypted in transit, access is limited by role (customer, staff, rider, owner), and every change to stock, money and roles is written to an audit log.</p>
    </PolicyPage>
  );
}
