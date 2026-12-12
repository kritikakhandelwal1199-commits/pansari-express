/**
 * The pitch demo team on the LIVE project: Firebase "test phone numbers" with one fixed code.
 * Shared by seed-live-demo.mjs (adds them) and clean-live-demo.mjs (removes them and their data).
 */
export const DEMO_CODE = '123456';

export const DEMO_TEAM = [
  { key: 'owner', phone: '+919999900001', name: 'Ramesh Agarwal (shop owner)', role: 'seller', vendorId: 'V1', storeIds: [] },
  { key: 'picker', phone: '+919999900002', name: 'Sunita (picker, Johari Bazaar)', role: 'staff', vendorId: 'V1', storeIds: ['S1'] },
  { key: 'rider', phone: '+919999900003', name: 'Vikram Singh', role: 'rider', homeStoreId: 'S1', kyc: 'VERIFIED' },
  { key: 'compliance', phone: '+919999900004', name: 'Meera Joshi (compliance)', role: 'compliance' },
  { key: 'priya', phone: '+919999900005', name: 'Priya Sharma', role: 'customer' },
  { key: 'neha', phone: '+919999900006', name: 'Neha Gupta', role: 'customer' },
  { key: 'arjun', phone: '+919999900007', name: 'Arjun Meena', role: 'rider', homeStoreId: 'S1', kyc: 'PENDING' },
  { key: 'staff2', phone: '+919999900008', name: 'Amit (counter, Malviya Nagar)', role: 'staff', vendorId: 'V1', storeIds: ['S2'] },
];

/** Reads the project's test phone numbers, lets `mutate` change them, writes them back. Returns how many remain. */
export async function updateTestNumbers(project, accessToken, mutate) {
  const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
  const h = { Authorization: `Bearer ${accessToken}`, 'x-goog-user-project': project, 'Content-Type': 'application/json' };
  const cur = await (await fetch(url, { headers: h })).json();
  const nums = { ...(cur.signIn?.phoneNumber?.testPhoneNumbers ?? {}) };
  const before = JSON.stringify(nums);
  mutate(nums);
  if (JSON.stringify(nums) !== before) {
    const r = await fetch(`${url}?updateMask=signIn.phoneNumber.testPhoneNumbers,signIn.phoneNumber.enabled`, { method: 'PATCH', headers: h, body: JSON.stringify({ signIn: { phoneNumber: { enabled: true, testPhoneNumbers: nums } } }) });
    if (!r.ok) throw new Error(`test numbers: ${r.status} ${await r.text()}`);
  }
  return Object.keys(nums).length;
}
