'use client';
/** Stage 6 — attendance: clock in / out card (staff + riders, location checked) and the owner's monthly register. */
import * as React from 'react';
import { Clock3, MapPin } from 'lucide-react';
import { attendanceRegister, ATTENDANCE_RADIUS_M, buildXlsx, featureOn, hoursText, monthDays } from '@pansari/shared';
import { ErrorNote, useToast } from '@/components/common';
import { Badge, Button, Card, EmptyState, Segmented, Skeleton, Table, Td, Th } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import { downloadBlob, errMsg, fmtTime } from '@/lib/utils';

export function getLocation(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

export function AttendanceCard({ storeId }: { storeId: string | null | undefined }) {
  const data = useData();
  const toast = useToast();
  const me = useResource(() => data.myAttendance(), [data]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (!featureOn('attendance')) return null;
  const open = me.data?.open ?? null;
  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const location = await getLocation();
      const r = open ? await data.clockOut({ location }) : await data.clockIn({ storeId: storeId ?? '', location });
      toast({ tone: r.flagged ? 'info' : 'good', text: open ? `Clocked out · ${hoursText(((r.outMs ?? Date.now()) - r.inMs) / 3_600_000)}` : r.flagged ? 'Clocked in — you seem far from the store, the owner will see that' : 'Clocked in' });
      me.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Clock3 className="size-5 text-kum" />
        <div>
          <div className="font-bold">{open ? `On duty since ${fmtTime(open.inMs)}` : 'Not clocked in'}</div>
          <div className="text-[12px] text-muted">Location is checked — be within {ATTENDANCE_RADIUS_M} m of the store.</div>
        </div>
      </div>
      <Button variant={open ? 'outline' : 'leaf'} disabled={busy || me.loading || (!open && !storeId)} onClick={go}>
        <MapPin className="size-4" /> {open ? 'Clock out' : 'Clock in'}
      </Button>
      {err ? <div className="w-full"><ErrorNote>{err}</ErrorNote></div> : null}
    </Card>
  );
}

const IST = 330 * 60_000;
function monthRange(offset: number) {
  const d = new Date(Date.now() + IST);
  const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1) - IST;
  const to = offset === 0 ? Date.now() : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 1) - IST - 1;
  return { from, to, label: new Date(from + IST).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}

export function AttendanceRegister() {
  const data = useData();
  const [m, setM] = React.useState<'0' | '-1'>('0');
  const r = monthRange(Number(m));
  const list = useResource(() => data.listAttendance({ fromMs: r.from, toMs: r.to }), [data, m]);
  const reg = attendanceRegister(list.data ?? [], Date.now());
  const days = monthDays(r.from, r.to);
  function excel() {
    const x = buildXlsx([
      { name: 'Register', rows: [['Name', 'Days present', 'Hours', 'Flagged', ...days.map((d) => d.slice(8))], ...reg.map((p) => [p.name, p.daysPresent, p.totalHours, p.flagged, ...days.map((d) => p.days[d] ?? '')])] },
      { name: 'Entries', rows: [['Name', 'Role', 'Store', 'In', 'Out', 'In distance m', 'Out distance m', 'Flagged'], ...(list.data ?? []).map((a) => [a.name, a.role, a.storeId, fmtTime(a.inMs), a.outMs ? fmtTime(a.outMs) : 'Open', a.inDistanceM ?? '', a.outDistanceM ?? '', a.flagged ? 'Yes' : ''])] },
    ]);
    downloadBlob(new Blob([x as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `attendance_${r.label.replace(/\s/g, '-')}.xlsx`);
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={m} onChange={setM} options={[{ value: '0', label: 'This month' }, { value: '-1', label: 'Last month' }]} />
        <Button variant="outline" disabled={!reg.length} onClick={excel}>
          Excel
        </Button>
      </div>
      {list.loading && !list.data ? <Skeleton className="h-40 rounded-2xl" /> : null}
      {list.data && !reg.length ? <EmptyState title={`No attendance in ${r.label}`}>Staff and riders clock in from their app; it shows here.</EmptyState> : null}
      {reg.length ? (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th className="text-right">Days</Th>
                <Th className="text-right">Hours</Th>
                {days.map((d) => (
                  <Th key={d} className="px-1 text-center text-[11px]">
                    {Number(d.slice(8))}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reg.map((p) => (
                <tr key={p.uid}>
                  <Td className="whitespace-nowrap font-semibold">
                    {p.name} {p.flagged ? <Badge tone="warn">{p.flagged} flagged</Badge> : null}
                  </Td>
                  <Td className="num text-right">{p.daysPresent}</Td>
                  <Td className="num text-right">{hoursText(p.totalHours)}</Td>
                  {days.map((d) => (
                    <Td key={d} className={`num px-1 text-center text-[11px] ${p.days[d] ? 'bg-leaf/10 font-bold text-leaf' : 'text-muted'}`}>
                      {p.days[d] ? Math.round(p.days[d]!) : '·'}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : null}
      <p className="text-[12px] text-muted">Hours per day. Flagged = clocked in or out more than {ATTENDANCE_RADIUS_M} m from the store, or a shift left open. Use it with your salary register.</p>
    </div>
  );
}
