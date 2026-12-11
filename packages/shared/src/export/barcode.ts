/**
 * Barcodes as SVG for shelf and product labels: EAN-13 for products that have one (or an in-store code made
 * from the product id), Code 128 (set B) for anything else. Pure functions — the web portal prints them.
 */
import { inStoreEan13, validEan13 } from '../ops/counter.js';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function ean13Bits(code: string): string {
  if (!validEan13(code)) throw new Error('Not a valid EAN-13 code');
  const first = Number(code[0]);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (PARITY[first]![i - 1] === 'L' ? L : G)[Number(code[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[Number(code[i])];
  return bits + '101';
}


/* Code 128 set B */
const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
export function code128Bits(text: string): string {
  if (!/^[\x20-\x7e]{1,40}$/.test(text)) throw new Error('Code 128 label text must be plain ASCII, up to 40 characters');
  const codes = [104, ...[...text].map((ch) => ch.charCodeAt(0) - 32)];
  const check = codes.reduce((a, c, i) => a + c * (i === 0 ? 1 : i), 0) % 103;
  let bits = '';
  for (const c of [...codes, check, 106]) {
    const w = C128[c]!;
    for (let i = 0; i < w.length; i++) bits += (i % 2 ? '0' : '1').repeat(Number(w[i]));
  }
  return bits;
}

/** Bars as an SVG string (no text). `module` = width of one bar unit in px. */
export function barsSvg(bits: string, opts: { height?: number; module?: number; quiet?: number } = {}): string {
  const m = opts.module ?? 2;
  const h = opts.height ?? 60;
  const q = (opts.quiet ?? 10) * m;
  let rects = '';
  let x = 0;
  for (let i = 0; i < bits.length; ) {
    if (bits[i] === '1') {
      let w = 0;
      while (bits[i + w] === '1') w++;
      rects += `<rect x="${q + x * m}" y="0" width="${w * m}" height="${h}"/>`;
      x += w;
      i += w;
    } else {
      x++;
      i++;
    }
  }
  const width = q * 2 + bits.length * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

/** Best barcode for a product label: its EAN-13 if valid, else Code 128 of its barcode text, else in-store EAN-13. */
export function labelBarcode(p: { productId: string; barcode: string | null }): { text: string; svg: string; kind: 'EAN13' | 'CODE128' } {
  const b = p.barcode?.trim() ?? '';
  if (validEan13(b)) return { text: b, svg: barsSvg(ean13Bits(b)), kind: 'EAN13' };
  if (b && /^[\x20-\x7e]{1,40}$/.test(b)) return { text: b, svg: barsSvg(code128Bits(b), { module: 1.5 }), kind: 'CODE128' };
  const e = inStoreEan13(p.productId);
  return { text: e, svg: barsSvg(ean13Bits(e)), kind: 'EAN13' };
}
