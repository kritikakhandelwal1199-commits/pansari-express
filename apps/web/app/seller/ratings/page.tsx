'use client';
import * as React from 'react';
import Link from 'next/link';
import { ratingSummary } from '@pansari/shared';
import { Stars } from '@/components/engage';
import { PageHead, useSeller } from '@/components/seller';
import { Badge, Card, CardTitle, EmptyState, Skeleton, Stat } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import { fmtTime } from '@/lib/utils';

export default function RatingsPage() {
  const data = useData();
  const { storeId, store } = useSeller();
  const list = useResource(() => (storeId ? data.listRatings(storeId, 100) : Promise.resolve([])), [data, storeId]);
  const rows = list.data ?? [];
  const order = ratingSummary(rows.map((r) => r.stars));
  const rider = ratingSummary(rows.map((r) => r.riderStars ?? 0).filter(Boolean));
  const byRider = new Map<string, number[]>();
  for (const r of rows) if (r.riderName && r.riderStars) byRider.set(r.riderName, [...(byRider.get(r.riderName) ?? []), r.riderStars]);
  const tagCount = new Map<string, number>();
  for (const r of rows) for (const t of r.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);

  return (
    <>
      <PageHead title="Ratings" sub={`What customers said about orders from ${store?.name ?? 'this store'}.`} />
      {list.loading && !list.data ? <Skeleton className="h-40" /> : null}
      {list.data && !rows.length ? <EmptyState title="No ratings yet">Customers can rate an order once it is delivered.</EmptyState> : null}
      {rows.length ? (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Order rating" value={order.avg ? `${order.avg} ★` : '—'} sub={`${order.count} rating${order.count === 1 ? '' : 's'}`} tone="brand" />
            <Stat label="Delivery rating" value={rider.avg ? `${rider.avg} ★` : '—'} sub={`${rider.count} rider rating${rider.count === 1 ? '' : 's'}`} />
            <Stat label="Low ratings (1–2★)" value={String(order.dist[0] + order.dist[1])} sub="read these first" />
          </div>
          {tagCount.size || byRider.size ? (
            <Card className="grid gap-3 sm:grid-cols-2">
              <div>
                <CardTitle className="mb-2">What came up</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  {[...tagCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => (
                    <Badge key={t}>
                      {t} · {n}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <CardTitle className="mb-2">Riders</CardTitle>
                {[...byRider].map(([name, s]) => {
                  const r = ratingSummary(s);
                  return (
                    <div key={name} className="flex items-center justify-between text-sm">
                      <span className="font-semibold">{name}</span>
                      <span className="num">
                        {r.avg} ★ · {r.count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}
          <div className="grid gap-2">
            {[...rows].sort((a, b) => a.stars - b.stars || b.atMs - a.atMs).map((r) => (
              <Card key={r.orderId} className="grid gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Stars value={r.stars} size="sm" label="Order rating" />
                  <span className="text-[12px] text-muted">{fmtTime(r.atMs)}</span>
                </div>
                {r.comment ? <p className="text-[15px]">“{r.comment}”</p> : null}
                <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
                  <span>{r.customerName ?? 'Customer'}</span>
                  <span>·</span>
                  <Link className="underline" href={`/seller/orders?focus=${r.orderId}`}>
                    order {r.orderId.slice(-6).toUpperCase()}
                  </Link>
                  {r.riderName ? <span>· rider {r.riderName}{r.riderStars ? ` ${r.riderStars}★` : ''}</span> : null}
                  {r.tags.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
