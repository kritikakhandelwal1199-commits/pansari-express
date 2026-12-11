import { describe, expect, it } from 'vitest';
import { attendanceRegister, barsSvg, checkLocation, code128Bits, ean13Bits, ean13CheckDigit, inStoreEan13, isRetryable, labelBarcode, latestStableReading, matchCounterScan, newClientRef, parseScaleReading, parseWeighedBarcode, planClockIn, retryDelayMs, validClientRef, validEan13 } from '../src/index.js';

describe('stage 6 — counter, scale, labels, attendance', () => {
  it('offline bill refs and retry rules', () => {
    const r = newClientRef(Date.UTC(2026, 11, 11));
    expect(validClientRef(r)).toBe(true);
    expect(validClientRef('../x')).toBe(false);
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryable({ code: 'functions/unavailable', message: 'x' })).toBe(true);
    expect(isRetryable({ code: 'functions/failed-precondition', message: 'Only 2 in stock' })).toBe(false);
    expect(retryDelayMs(0)).toBe(5000);
    expect(retryDelayMs(10)).toBe(300_000);
  });
  it('reads common scale outputs and weighed-label barcodes', () => {
    expect(parseScaleReading('ST,GS,+  1.250kg')).toEqual({ kg: 1.25, stable: true });
    expect(parseScaleReading('US,GS,+  1.180kg')).toEqual({ kg: 1.18, stable: false });
    expect(parseScaleReading('  750 g')).toEqual({ kg: 0.75, stable: true });
    expect(parseScaleReading('+000.000kg')).toBeNull();
    expect(parseScaleReading('W:0.500KG')).toEqual({ kg: 0.5, stable: true });
    expect(latestStableReading('ST,GS,+  0.900kg\r\nUS,GS,+  1.010kg\r\nST,GS,+  1.000kg\r\nUS,GS,+  1.020kg')).toEqual({ kg: 1, stable: true });
    const body = '210123401250';
    const code = body + ean13CheckDigit(body);
    expect(validEan13(code)).toBe(true);
    expect(parseWeighedBarcode(code)).toEqual({ itemCode: '01234', kg: 1.25, price: null });
    const products = [{ productId: 'haldi-loose', barcode: '01234' }, { productId: 'kaju-500', barcode: '8901234500048' }];
    expect(matchCounterScan(code, products)).toEqual({ product: products[0], qty: 1.25 });
    expect(matchCounterScan('8901234500048', products)?.product.productId).toBe('kaju-500');
    expect(matchCounterScan('kaju-500', products)?.product.productId).toBe('kaju-500');
  });
  it('draws EAN-13 and Code 128 bars', () => {
    expect(ean13Bits('8901234500040')).toHaveLength(95);
    expect(validEan13(inStoreEan13('kapur-50'))).toBe(true);
    expect(inStoreEan13('kapur-50')).toBe(inStoreEan13('kapur-50'));
    const c = code128Bits('PX-KAPUR');
    expect(c.length).toBe(11 * (1 + 8 + 1) + 13);
    expect(barsSvg(c)).toMatch(/^<svg/);
    expect(labelBarcode({ productId: 'x', barcode: null }).kind).toBe('EAN13');
    expect(labelBarcode({ productId: 'x', barcode: 'ABC-1' }).kind).toBe('CODE128');
  });
  it('attendance: location check, no double clock-in, monthly hours', () => {
    const shop = { lat: 26.9239, lng: 75.8267 };
    expect(checkLocation({ lat: 26.9240, lng: 75.8268 }, shop).far).toBe(false);
    expect(checkLocation({ lat: 26.95, lng: 75.8267 }, shop).far).toBe(true);
    expect(() => checkLocation(null, shop)).toThrow(/location/);
    const t0 = Date.UTC(2026, 11, 10, 3, 30);
    expect(() => planClockIn({ uid: 'a', name: 'A', storeId: 'S1', inMs: t0, outMs: null, inDistanceM: 5, outDistanceM: null, flagged: false }, t0 + 3_600_000)).toThrow(/clock out first/);
    const reg = attendanceRegister(
      [
        { uid: 'a', name: 'Ramesh', storeId: 'S1', inMs: t0, outMs: t0 + 8.5 * 3_600_000, inDistanceM: 5, outDistanceM: 8, flagged: false },
        { uid: 'a', name: 'Ramesh', storeId: 'S1', inMs: t0 + 86_400_000, outMs: t0 + 86_400_000 + 4 * 3_600_000, inDistanceM: 900, outDistanceM: 5, flagged: true },
      ],
      t0 + 3 * 86_400_000,
    );
    expect(reg[0]!.totalHours).toBe(12.5);
    expect(reg[0]!.daysPresent).toBe(2);
    expect(reg[0]!.flagged).toBe(1);
  });
});
