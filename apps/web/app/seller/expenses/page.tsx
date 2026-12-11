'use client';
import { Expenses } from '@/components/books';
import { PageHead } from '@/components/seller';

export default function ExpensesPage() {
  return (
    <>
      <PageHead title="Expenses" sub="Rent, salaries, electricity and other running costs — they come off your profit." />
      <Expenses />
    </>
  );
}
