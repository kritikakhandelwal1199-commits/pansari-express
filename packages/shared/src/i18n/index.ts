/**
 * Hindi / English UI. The app is written in English; `translate` turns a shown string into Hindi when the
 * person picked Hindi. Unknown text stays English, so a missing entry never breaks a screen.
 */
import { HI, HI_PATTERNS } from './hi.js';

export type Lang = 'en' | 'hi';
export const LANGS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी' },
];
export const LANG_KEY = 'px-lang';

export function normaliseLang(v: unknown): Lang {
  return v === 'hi' ? 'hi' : 'en';
}

const cache = new Map<string, string>();

/** Translates one piece of text, keeping its leading/trailing spaces. */
export function translate(lang: Lang, text: string): string {
  if (lang === 'en' || !text) return text;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const core = m[2]!;
  if (!core || !/[A-Za-z]/.test(core)) return text;
  let out = cache.get(core);
  if (out === undefined) {
    out = HI[core] ?? '';
    if (!out) {
      for (const [rx, to] of HI_PATTERNS) {
        if (rx.test(core)) {
          out = core.replace(rx, to);
          break;
        }
      }
    }
    if (!out && core.endsWith(':') && HI[core.slice(0, -1)]) out = `${HI[core.slice(0, -1)]}:`;
    if (!out && core.endsWith('…') && HI[core.slice(0, -1)]) out = `${HI[core.slice(0, -1)]}…`;
    cache.set(core, out);
  }
  return out ? m[1] + out + m[3] : text;
}

/** Number of Hindi entries (shown on the language switch for transparency). */
export const HINDI_ENTRIES = Object.keys(HI).length;

export { HI, HI_PATTERNS };
