'use client';
import { Reports } from '@/components/books';
import { PageHead } from '@/components/seller';

export default function ReportsPage() {
  return (
    <>
      <PageHead title="Profit & reports" sub="What the shop earned, and the files your accountant needs." />
      <Reports />
    </>
  );
}
