'use client';
/** Outside services: what is switched on, which keys are missing, and how to turn each one on. */
import * as React from 'react';
import { PageHead } from '@/components/seller';
import { ErrorNote } from '@/components/common';
import { Badge, Card, CardTitle, Skeleton } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';

const ROWS: { key: 'payments' | 'payouts' | 'whatsapp' | 'irn'; title: string; on: string; what: string; needs: string }[] = [
  { key: 'payments', title: 'Online payment — Razorpay', on: 'razorpay', what: 'Customers pay by UPI or card on Razorpay’s page; the order is placed when the money arrives. Failed orders are refunded automatically.', needs: 'Razorpay account with KYC → API keys (key id + secret) and a webhook secret. Webhook URL below, events: payment_link.paid, payment_link.expired, payout.*' },
  { key: 'payouts', title: 'Rider payouts — RazorpayX', on: 'razorpayx', what: 'Pay riders’ earnings straight to their UPI id or bank account from the Riders page. A failed payout goes back to unpaid earnings.', needs: 'RazorpayX current account (separate KYC) → account number; uses the same API keys.' },
  { key: 'whatsapp', title: 'WhatsApp Business', on: 'cloud', what: 'Order updates to customers and khata reminders as WhatsApp messages from the shop’s number.', needs: 'Meta Business verification, a WhatsApp number on the Cloud API, a permanent token, and two approved templates: order_update, khata_reminder.' },
  { key: 'irn', title: 'E-invoice IRN — GSP', on: 'gsp', what: 'B2B bills get a real IRN and signed QR from the GST portal through your GSP. Needed only above ₹5 crore turnover.', needs: 'A GSP account (base URL, client id + secret) and the e-invoice API user for your GSTIN.' },
];

export default function IntegrationsPage() {
  const data = useData();
  const s = useResource(() => data.integrationStatus(), [data]);
  return (
    <>
      <PageHead title="Integrations" sub="Built into the app and switched off until your accounts are ready. Nothing here is charged until you turn it on." />
      {s.loading && !s.data ? <Skeleton className="h-64 rounded-2xl" /> : null}
      {s.error ? <ErrorNote>{s.error}</ErrorNote> : null}
      {s.data ? (
        <div className="grid gap-3">
          {ROWS.map((r) => {
            const st = s.data![r.key];
            const on = st.mode === r.on;
            return (
              <Card key={r.key} className="grid gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>{r.title}</CardTitle>
                  {on ? <Badge tone={st.missing.length ? 'warn' : 'good'}>{st.missing.length ? 'On — keys missing' : 'On'}</Badge> : <Badge tone="neutral">{st.mode === 'mock' ? 'Test mode' : 'Off'}</Badge>}
                </div>
                <p className="text-[14px]">{r.what}</p>
                <p className="text-[13px] text-muted">Needs: {r.needs}</p>
                {st.missing.length ? <p className="text-[13px] text-warn">Missing: {st.missing.join(', ')}</p> : null}
                {r.key === 'payments' && 'testKeys' in st && st.testKeys && on ? <p className="text-[13px] text-warn">Using Razorpay test keys — no real money moves.</p> : null}
              </Card>
            );
          })}
          {s.data.webhookUrl ? (
            <Card className="grid gap-1">
              <CardTitle>Razorpay webhook URL</CardTitle>
              <code className="break-all rounded-lg bg-surface-2 p-2 text-[13px]" data-no-translate>{s.data.webhookUrl}</code>
            </Card>
          ) : null}
          <p className="text-[13px] text-muted">To switch one on: set its mode and keys in Cloud Shell (docs/INTEGRATIONS.md has the exact commands), then redeploy the functions. Push notifications and app-store builds are set up the same way — see the same file.</p>
        </div>
      ) : null}
    </>
  );
}
