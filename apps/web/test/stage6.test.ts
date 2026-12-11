import { describe, expect, it } from 'vitest';
import { newClientRef } from '@pansari/shared';
import { DemoDataClient } from '@/lib/data/demo';

const fresh = () => new DemoDataClient({ storage: null, sessionStorage: null });
const login = async (c: DemoDataClient, phone: string) => c.verifyOtp((await c.sendOtp(phone)).verificationId, '123456');
const OWNER = '+919999999991';
const RAMESH = '+919999999992';

describe('stage 6 — offline counter bills and attendance', () => {
  it('an offline bill sent twice (lost reply) is billed once', async () => {
    const c = fresh();
    await login(c, RAMESH);
    const ref = newClientRef();
    const sale = { storeId: 'S1', channel: 'POS_WALKIN' as const, items: [{ productId: 'kapur-50', qty: 2 }], payment: { method: 'CASH' as const }, clientRef: ref, offlineAtMs: Date.now() - 60_000 };
    const before = (await c.listInventory('S1')).find((r) => r.productId === 'kapur-50')!.onHand;
    const a = await c.commitSale(sale);
    const b = await c.commitSale(sale);
    expect(b.invoiceNo).toBe(a.invoiceNo);
    expect((await c.listInventory('S1')).find((r) => r.productId === 'kapur-50')!.onHand).toBe(before - 2);
    const other = await c.commitSale({ ...sale, clientRef: newClientRef() });
    expect(other.invoiceNo).not.toBe(a.invoiceNo);
  });

  it('staff clock in at the store, are flagged when far, and the owner sees the register', async () => {
    const c = fresh();
    await login(c, RAMESH);
    const s1 = (await c.listStores()).find((s) => s.storeId === 'S1')!;
    const at = (s1 as unknown as { location: { lat: number; lng: number } }).location;
    await expect(c.clockIn({ storeId: 'S1', location: null })).rejects.toThrow(/location/);
    await expect(c.clockIn({ storeId: 'G1', location: at })).rejects.toThrow(/do not work/);
    const inn = await c.clockIn({ storeId: 'S1', location: { lat: at.lat + 0.0005, lng: at.lng } });
    expect(inn.flagged).toBe(false);
    await expect(c.clockIn({ storeId: 'S1', location: at })).rejects.toThrow(/clock out first/);
    const out = await c.clockOut({ location: { lat: at.lat + 0.05, lng: at.lng } });
    expect(out.flagged).toBe(true);
    expect((await c.myAttendance()).open).toBeNull();
    await expect(c.listAttendance({ fromMs: 0, toMs: Date.now() })).rejects.toThrow(/shop owner/);
    await c.signOut();
    await login(c, OWNER);
    await expect(c.clockIn({ storeId: 'S1', location: at })).rejects.toThrow(/staff and riders/);
    const reg = await c.listAttendance({ fromMs: Date.now() - 86_400_000, toMs: Date.now() + 1000 });
    expect(reg).toHaveLength(1);
    expect(reg[0]!.name).toBe('Ramesh');
  });
});
