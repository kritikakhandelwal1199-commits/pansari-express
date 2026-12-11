import * as React from 'react';
import { ScrollView } from 'react-native';
import { StoreSwitch, useStore } from '@/components/role';
import { ReturnsList } from '@/components/returns';

export default function OwnerReturns() {
  const { storeId } = useStore();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
      <StoreSwitch />
      <ReturnsList storeId={storeId} />
    </ScrollView>
  );
}
