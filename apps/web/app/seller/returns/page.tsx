'use client';
import { ReturnsQueue } from '@/components/returns';
import { PageHead, useSeller } from '@/components/seller';

export default function ReturnsPage() {
  const { storeId, store } = useSeller();
  return (
    <>
      <PageHead title="Returns" sub={`Items customers reported as damaged, missing or wrong at ${store?.name ?? 'this store'}. Approving refunds their wallet and issues a GST credit note.`} />
      <ReturnsQueue storeId={storeId} />
    </>
  );
}
