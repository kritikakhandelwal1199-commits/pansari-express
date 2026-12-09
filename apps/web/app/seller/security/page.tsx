'use client';
import * as React from 'react';
import { STAFF_IDLE_MINUTES } from '@pansari/shared';
import { DevicesList, LoginHistory } from '@/components/engage';
import { PageHead, useSeller } from '@/components/seller';
import { Card, CardTitle } from '@/components/ui';

export default function SecurityPage() {
  const { user } = useSeller();
  const owner = user.role === 'seller' || user.role === 'super_admin';
  return (
    <>
      <PageHead title="Sign-ins & devices" sub={`Staff screens sign out by themselves after ${STAFF_IDLE_MINUTES} minutes without use. Sign out any phone or browser you no longer use.`} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card className="grid h-fit gap-3">
          <CardTitle>Your devices</CardTitle>
          <DevicesList />
        </Card>
        {owner ? <LoginHistory /> : null}
      </div>
    </>
  );
}
