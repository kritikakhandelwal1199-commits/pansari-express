'use client';
/**
 * Stage 6 counter tools for the POS:
 *   useOutbox   bills made with no internet are kept in this browser and sent when it is back (same clientRef
 *               every retry, so the server never bills twice); the catalogue is cached for offline search
 *   useScale    a USB / serial weighing scale through Web Serial (Chrome / Edge), latest stable reading
 */
import * as React from 'react';
import { CloudOff, RefreshCw, Scale, Trash2 } from 'lucide-react';
import { CATALOG_CACHE_KEY, isRetryable, latestStableReading, newClientRef, OFFLINE_KEY, retryDelayMs, type OfflineSale, type ScaleReading } from '@pansari/shared';
import { useToast } from '@/components/common';
import { Badge, Button, Dialog, DialogContent } from '@/components/ui';
import { useData } from '@/lib/data/provider';
import type { InventoryRow } from '@/lib/data/types';
import { errMsg, fmtTime, rs } from '@/lib/utils';

const read = (): OfflineSale[] => {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_KEY) ?? '[]') as OfflineSale[];
  } catch {
    return [];
  }
};
const write = (l: OfflineSale[]) => {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(l));
  } catch {}
};

export function cacheCatalog(storeId: string, rows: InventoryRow[]) {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY(storeId), JSON.stringify({ at: Date.now(), rows }));
  } catch {}
}
export function cachedCatalog(storeId: string): InventoryRow[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(CATALOG_CACHE_KEY(storeId)) ?? 'null') as { rows: InventoryRow[] } | null;
    return v?.rows ?? null;
  } catch {
    return null;
  }
}

export function useOnline() {
  const [online, setOnline] = React.useState(true);
  React.useEffect(() => {
    const set = () => setOnline(navigator.onLine);
    set();
    window.addEventListener('online', set);
    window.addEventListener('offline', set);
    return () => (window.removeEventListener('online', set), window.removeEventListener('offline', set));
  }, []);
  return online;
}

export function useOutbox(onSynced?: () => void) {
  const data = useData();
  const toast = useToast();
  const online = useOnline();
  const [list, setList] = React.useState<OfflineSale[]>([]);
  const nextAt = React.useRef<Record<string, number>>({});
  const flushing = React.useRef(false);
  React.useEffect(() => setList(read()), []);
  const update = (fn: (l: OfflineSale[]) => OfflineSale[]) => {
    const next = fn(read());
    write(next);
    setList(next);
  };

  const flush = React.useCallback(async () => {
    if (flushing.current || !navigator.onLine) return;
    flushing.current = true;
    try {
      for (const s of read()) {
        if (s.status === 'FAILED' || (nextAt.current[s.clientRef] ?? 0) > Date.now()) continue;
        try {
          const res = await data.commitSale({ storeId: s.storeId, channel: 'POS_WALKIN', items: s.items.map((i) => ({ productId: i.productId, qty: i.qty })), payment: s.payment, buyer: s.buyer ?? undefined, clientRef: s.clientRef, offlineAtMs: s.createdMs });
          update((l) => l.filter((x) => x.clientRef !== s.clientRef));
          toast({ tone: 'good', text: `Offline bill sent · ${res.invoiceNo} · ${rs(res.grandTotal)}` });
          onSynced?.();
        } catch (e) {
          if (isRetryable(e)) {
            nextAt.current[s.clientRef] = Date.now() + retryDelayMs(s.attempts);
            update((l) => l.map((x) => (x.clientRef === s.clientRef ? { ...x, attempts: x.attempts + 1, lastError: errMsg(e) } : x)));
            break; // still offline — try again later
          }
          update((l) => l.map((x) => (x.clientRef === s.clientRef ? { ...x, status: 'FAILED', attempts: x.attempts + 1, lastError: errMsg(e) } : x)));
          toast({ tone: 'bad', text: `An offline bill could not be saved: ${errMsg(e)}` });
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [data, toast, onSynced]);

  React.useEffect(() => {
    if (online) void flush();
    const t = setInterval(() => void flush(), 15_000);
    return () => clearInterval(t);
  }, [online, flush]);

  const queue = React.useCallback((s: Omit<OfflineSale, 'clientRef' | 'createdMs' | 'status' | 'attempts' | 'lastError'>) => {
    const sale: OfflineSale = { ...s, clientRef: newClientRef(), createdMs: Date.now(), status: 'QUEUED', attempts: 0, lastError: null };
    update((l) => [...l, sale]);
    return sale;
  }, []);
  const retry = (ref: string) => {
    delete nextAt.current[ref];
    update((l) => l.map((x) => (x.clientRef === ref ? { ...x, status: 'QUEUED' } : x)));
    void flush();
  };
  const discard = (ref: string) => update((l) => l.filter((x) => x.clientRef !== ref));
  return { online, list, queue, flush, retry, discard };
}

export function OutboxBadge({ box }: { box: ReturnType<typeof useOutbox> }) {
  const [open, setOpen] = React.useState(false);
  if (box.online && !box.list.length) return null;
  const failed = box.list.filter((s) => s.status === 'FAILED').length;
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex h-10 items-center gap-1.5 rounded-xl border border-warn/50 bg-warn/10 px-3 text-[13px] font-bold">
        <CloudOff className="size-4" />
        {box.online ? '' : 'Offline · '}
        {box.list.length ? `${box.list.length} bill${box.list.length === 1 ? '' : 's'} to send` : 'bills save on this device'}
        {failed ? <Badge tone="bad">{failed} need attention</Badge> : null}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Bills saved on this device" description="Made while the internet was down. They are sent automatically — the GST bill number is given when each one reaches the server.">
          <div className="grid gap-2">
            {!box.list.length ? <p className="text-muted">Nothing waiting.</p> : null}
            {box.list.map((s) => (
              <div key={s.clientRef} className="grid gap-1 rounded-xl border border-line p-3">
                <div className="flex justify-between gap-2">
                  <b>{fmtTime(s.createdMs)}</b>
                  <span className="num font-bold">≈ {rs(s.estimate)}</span>
                </div>
                <div className="text-[13px] text-muted">{s.items.map((i) => `${i.name} × ${i.qty}`).join(', ')} · {s.payment.method}</div>
                {s.lastError ? <div className={`text-[13px] ${s.status === 'FAILED' ? 'text-danger' : 'text-muted'}`}>{s.status === 'FAILED' ? 'Not saved: ' : 'Last try: '}{s.lastError}</div> : null}
                {s.status === 'FAILED' ? (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => box.retry(s.clientRef)}>
                      <RefreshCw className="size-4" /> Try again
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => box.discard(s.clientRef)}>
                      <Trash2 className="size-4" /> Remove (bill by hand)
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
            {box.online && box.list.length ? (
              <Button onClick={() => void box.flush()}>
                <RefreshCw className="size-4" /> Send now
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ---------------- weighing scale (Web Serial) ---------------- */
interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}
export function useScale() {
  const toast = useToast();
  const [reading, setReading] = React.useState<ScaleReading | null>(null);
  const [connected, setConnected] = React.useState(false);
  const port = React.useRef<SerialPortLike | null>(null);
  const reader = React.useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const supported = typeof navigator !== 'undefined' && 'serial' in navigator;
  const disconnect = React.useCallback(async () => {
    try {
      await reader.current?.cancel();
      await port.current?.close();
    } catch {}
    reader.current = null;
    port.current = null;
    setConnected(false);
    setReading(null);
  }, []);
  const connect = React.useCallback(async (baudRate = 9600) => {
    try {
      const p = (await (navigator as unknown as { serial: { requestPort(): Promise<SerialPortLike> } }).serial.requestPort()) as SerialPortLike;
      await p.open({ baudRate });
      port.current = p;
      setConnected(true);
      const dec = new TextDecoder();
      let buf = '';
      const r = p.readable!.getReader();
      reader.current = r;
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await r.read();
            if (done) break;
            buf = (buf + dec.decode(value)).slice(-400);
            const s = latestStableReading(buf);
            if (s) setReading(s);
          }
        } catch {
          /* port closed */
        }
      })();
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') toast({ tone: 'bad', text: `Scale: ${errMsg(e)}` });
    }
  }, [toast]);
  React.useEffect(() => () => void disconnect(), [disconnect]);
  return { supported, connected, reading, connect, disconnect };
}

export function ScaleChip({ scale }: { scale: ReturnType<typeof useScale> }) {
  if (!scale.supported) return null;
  return scale.connected ? (
    <button onClick={() => void scale.disconnect()} className="num flex h-10 items-center gap-1.5 rounded-xl border border-leaf bg-leaf/10 px-3 text-[13px] font-bold text-leaf" title="Disconnect scale">
      <Scale className="size-4" /> {scale.reading ? `${scale.reading.kg.toFixed(3)} kg` : 'Waiting…'}
    </button>
  ) : (
    <Button variant="outline" size="sm" onClick={() => void scale.connect()} title="Connect a USB / serial weighing scale">
      <Scale className="size-4" /> Scale
    </Button>
  );
}
