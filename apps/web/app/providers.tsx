'use client';
import { DataProvider } from '@/lib/data/provider';
import type { DataClient } from '@/lib/data/types';
import { ToastProvider, DemoRibbon } from '@/components/common';
import { SessionGuard } from '@/components/engage';
import { LangProvider } from '@/components/lang';

export function Providers({ children, client }: { children: React.ReactNode; client?: DataClient }) {
  return (
    <DataProvider client={client}>
      <LangProvider>
      <ToastProvider>
        <DemoRibbon />
        <SessionGuard />
        {children}
      </ToastProvider>
      </LangProvider>
    </DataProvider>
  );
}
