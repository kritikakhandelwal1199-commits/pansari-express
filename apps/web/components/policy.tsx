import Link from 'next/link';
import { BRAND } from '@pansari/shared';

export function PolicyPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed">
      <Link href="/" className="font-brand text-2xl text-kum">
        {BRAND.name}
      </Link>
      <h1 className="mt-6 text-3xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-[13px] text-muted">Last updated {updated}</p>
      <div className="mt-6 grid gap-4 [&_h2]:mt-2 [&_h2]:text-lg [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc">{children}</div>
      <p className="mt-10 text-[13px] text-muted">
        Questions: {BRAND.support.email ?? BRAND.support.phone ?? 'use Help in the app'}.
      </p>
    </main>
  );
}
