# Click-through tests (demo build)

Real browser tests of every role and flow against the built demo site. Run in order; a persistent
browser profile (`/tmp/e2e-profile`) carries the demo shop's state from one step to the next.

```bash
cd apps/web && NEXT_PUBLIC_BASE_PATH=/pansari-express npx next build      # → apps/web/out
mkdir -p /tmp/site && ln -sfn $PWD/out /tmp/site/pansari-express && (cd /tmp/site && python3 -m http.server 8770 &)
rm -rf /tmp/e2e-profile
python3 e2e/smoke.py                      # every role opens every page, no errors
for f in f0 f1a f1b f1c f1d f1e f1f f1g f1h f1i f2 f2f f3b f3c f3e f3f f4c f5d f5e f6c f6e f7c f7e f8c f8d f9b f10b f11 f12 p6; do python3 e2e/flows/$f.py; done
```

| Script | What it checks |
|---|---|
| f1a–f1i | Customer COD order → picker accepts, assigns rider, ticks items, packs → rider collects, starts, wrong code refused, delivers with code → owner receives COD cash → customer sees GST invoice |
| f2, f2f | Invoice PDF; wallet order + cancel → full refund; cart total = bill (GST + rounding); Ajmer address refused |
| f3b–f3f | Store QR (fake QR refused) → walk-in cart → checkout code → POS redeem → bill; code reused refused; UPI bill; GSTIN check digit; B2B bill + A4 PDF |
| f4c | Receive stock: expired batch refused; earliest-expiry batch sold first |
| f5d, f5e | Rider KYC (masked Aadhaar tick) → locked off shift → compliance verifies → can go on shift |
| f6c, f6e | Batch recall → off shelf, POS and online; owner warning |
| f7c, f7e | Hygiene checklists, flagged issue → compliance "Needs action" |
| f8c, f8d | Admin adds staff by phone (store-scoped), HSN re-rate reaches the POS |
| f9b | New product: unknown HSN blocked, saved → compliance approves |
| f10b | Help chat (Hinglish) → help request reaches the shop |
| f11 | Shop rejects a paid order → customer sees reason, refund to wallet |
| f12 | Rider delivery photo → customer sees it; owner records rider payout |
| f0 | Customer signs in on the shared profile (start of the chain) |
| p6 | Phase 6: festival banner + once-a-day popup, Hinglish search, sale price, coupon (first-order refused, FREEDEL), tip, delivery slot, store notification, owner adds a Diwali banner in one tap and switches it off, sign-ins, ratings |
| m1 | Phone app (expo web export served by spa_server.py on :8781): every role's screens |
| p5 | Phase 5: dashboard, khata payment, POS khata bill, GSTR-1 JSON |
