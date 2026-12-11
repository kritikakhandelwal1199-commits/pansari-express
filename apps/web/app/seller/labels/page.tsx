'use client';
/** Barcode labels for shelves and packets: pick items and copies, print on an A4 sheet (24 per page) or a 50×25 mm label roll. */
import * as React from 'react';
import { Printer } from 'lucide-react';
import { BRAND, labelBarcode } from '@pansari/shared';
import { PageHead, useSeller } from '@/components/seller';
import { Button, Card, Input, Segmented, Skeleton } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import { rs } from '@/lib/utils';

type Layout = 'a4' | 'roll';

export default function LabelsPage() {
  const data = useData();
  const { storeId, store } = useSeller();
  const inv = useResource(() => (storeId ? data.listInventory(storeId) : Promise.resolve([])), [data, storeId]);
  const [q, setQ] = React.useState('');
  const [copies, setCopies] = React.useState<Record<string, number>>({});
  const [layout, setLayout] = React.useState<Layout>('a4');
  const [showPrice, setShowPrice] = React.useState(true);
  const rows = (inv.data ?? []).filter((r) => !q || r.product.name.toLowerCase().includes(q.toLowerCase()) || r.product.barcode === q.trim());
  const picked = (inv.data ?? []).flatMap((r) => Array.from({ length: copies[r.productId] ?? 0 }, () => r));
  const set = (id: string, n: number) => setCopies({ ...copies, [id]: Math.max(0, Math.min(200, n)) });

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #labels, #labels * { visibility: visible !important; }
          #labels { position: absolute; inset: 0; }
          @page { size: ${layout === 'a4' ? 'A4' : '50mm 25mm'}; margin: ${layout === 'a4' ? '10mm 7mm' : '0'}; }
        }
        .lbl-a4 { display: grid; grid-template-columns: repeat(3, 63.5mm); grid-auto-rows: 33.9mm; gap: 0 2.5mm; }
        .lbl-roll { display: grid; grid-template-columns: 50mm; grid-auto-rows: 25mm; }
        .lbl { overflow: hidden; padding: 1.5mm 2mm; display: flex; flex-direction: column; justify-content: space-between; color: #000; background: #fff; font-family: system-ui, sans-serif; break-inside: avoid; }
        .lbl-roll .lbl { break-after: page; }
        .lbl svg { width: 100%; height: ${layout === 'a4' ? '13mm' : '9mm'}; }
      `}</style>
      <div className="no-print">
        <PageHead
          title="Barcode labels"
          sub={`${store?.name ?? ''} · items without a barcode get an in-store code the counter can scan.`}
          actions={
            <Button disabled={!picked.length} onClick={() => window.print()}>
              <Printer className="size-4" /> Print {picked.length || ''} label{picked.length === 1 ? '' : 's'}
            </Button>
          }
        />
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Segmented value={layout} onChange={setLayout} options={[{ value: 'a4', label: 'A4 sheet · 24 per page' }, { value: 'roll', label: 'Label roll · 50×25 mm' }]} />
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} /> Show our price
          </label>
          <Input className="max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" aria-label="Search items" />
          <Button variant="ghost" size="sm" onClick={() => setCopies(Object.fromEntries(rows.map((r) => [r.productId, Math.max(1, Math.floor(r.onHand))])))}>
            One per item on the shelf
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCopies({})}>
            Clear
          </Button>
        </div>
        {inv.loading && !inv.data ? <Skeleton className="h-64 rounded-2xl" /> : null}
        <Card className="grid gap-1 p-2">
          {rows.map((r) => (
            <div key={r.productId} className="flex items-center justify-between gap-3 border-b border-line px-2 py-1.5 last:border-0">
              <div className="min-w-0">
                <div className="truncate font-semibold">{r.product.name}</div>
                <div className="num text-[12px] text-muted">
                  {labelBarcode(r.product).text} · MRP {rs(r.mrp)} · {r.onHand} on shelf
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => set(r.productId, (copies[r.productId] ?? 0) - 1)} aria-label="One less label">
                  −
                </Button>
                <span className="num w-8 text-center font-bold">{copies[r.productId] ?? 0}</span>
                <Button size="sm" variant="outline" onClick={() => set(r.productId, (copies[r.productId] ?? 0) + 1)} aria-label="One more label">
                  +
                </Button>
              </div>
            </div>
          ))}
        </Card>
        {picked.length ? <h2 className="mt-6 mb-2 font-bold">Preview</h2> : null}
      </div>
      <div id="labels" className={layout === 'a4' ? 'lbl-a4' : 'lbl-roll'} data-no-translate>
        {picked.map((r, i) => {
          const b = labelBarcode(r.product);
          return (
            <div key={i} className="lbl" style={{ outline: '1px dashed #ddd' }}>
              <div style={{ fontSize: layout === 'a4' ? '9pt' : '7pt', fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.product.name}</div>
              <div dangerouslySetInnerHTML={{ __html: b.svg }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: layout === 'a4' ? '8pt' : '6.5pt' }}>
                <span>{b.text}</span>
                <span>
                  MRP {rs(r.mrp)}
                  {showPrice && r.sellingPrice < r.mrp ? <b> · {BRAND.shortName} {rs(r.sellingPrice)}</b> : null}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
