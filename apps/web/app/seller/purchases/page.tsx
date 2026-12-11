'use client';
import * as React from 'react';
import { PurchaseOrders, Suppliers } from '@/components/books';
import { PageHead, useSeller } from '@/components/seller';
import { Segmented } from '@/components/ui';

export default function PurchasesPage() {
  const { isOwner } = useSeller();
  const [tab, setTab] = React.useState<'po' | 'suppliers'>('po');
  return (
    <>
      <PageHead title="Purchases" sub={isOwner ? 'Order from suppliers on WhatsApp, receive against the order, and keep track of what you owe.' : 'Purchase orders for this store — receive them when the goods arrive.'} />
      {isOwner ? <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'po', label: 'Purchase orders' }, { value: 'suppliers', label: 'Suppliers & payables' }]} /> : null}
      {tab === 'po' || !isOwner ? <PurchaseOrders canEdit={isOwner} /> : <Suppliers />}
    </>
  );
}
