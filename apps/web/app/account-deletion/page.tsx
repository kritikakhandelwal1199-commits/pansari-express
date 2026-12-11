import { BRAND } from '@pansari/shared';
import { PolicyPage } from '@/components/policy';

export const metadata = { title: `Delete your account · ${BRAND.name}` };

export default function AccountDeletion() {
  return (
    <PolicyPage title="Delete your account" updated="11 December 2026">
      <p>You can ask us to delete your {BRAND.name} account and personal data at any time.</p>
      <h2>How</h2>
      <ul>
        <li>In the app: Account → “Delete my account”. This sends the request to the shop.</li>
        <li>Or message the shop from Help with “delete my account” from your registered number.</li>
      </ul>
      <h2>What happens</h2>
      <ul>
        <li>We confirm on your registered mobile and delete your profile, addresses, wishlist, alerts, devices and notifications within 30 days.</li>
        <li>Wallet money is refunded to you first; any khata (credit) due must be settled.</li>
        <li>GST invoices and the related order lines are kept for 8 years as the law requires, without your contact details where the law allows.</li>
      </ul>
    </PolicyPage>
  );
}
