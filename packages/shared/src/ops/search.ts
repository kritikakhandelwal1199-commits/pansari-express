/**
 * Product search that understands how people type in a kirana: Hindi names in English letters,
 * English names, common misspellings ("kaju" / "cashew", "elaichi" / "ilaichi" / "cardamom").
 * Small catalogues only (runs in the app over the store's listed items).
 */

/** Groups of words that mean the same thing. Every word in a group finds the others. */
export const SEARCH_SYNONYMS: string[][] = [
  ['kaju', 'cashew', 'kajoo'],
  ['badam', 'almond', 'badaam'],
  ['kishmish', 'raisin', 'kismis', 'munakka'],
  ['akhrot', 'walnut'],
  ['pista', 'pistachio'],
  ['khajur', 'dates', 'khajoor', 'chuhara'],
  ['elaichi', 'ilaichi', 'cardamom'],
  ['kesar', 'saffron', 'zafran'],
  ['haldi', 'turmeric'],
  ['kapur', 'camphor', 'kapoor'],
  ['dhoop', 'incense', 'agarbatti', 'agarbati'],
  ['ghee', 'clarified butter'],
  ['atta', 'flour', 'aata'],
  ['chai', 'tea', 'chai patti', 'chaipatti'],
  ['namak', 'salt'],
  ['tel', 'oil', 'sarson', 'mustard'],
  ['gond', 'edible gum', 'gondh'],
  ['mehndi', 'mehendi', 'henna'],
  ['roli', 'kumkum', 'sindoor'],
  ['thali', 'plate'],
  ['diya', 'diye', 'lamp'],
  ['shatavari', 'satavari'],
  ['panjiri', 'panjeeri'],
  ['kamarkas', 'kamar kas'],
  ['ajwain', 'carom'],
  ['jeera', 'cumin'],
  ['saunf', 'fennel'],
  ['til', 'sesame'],
  ['gud', 'jaggery', 'gur'],
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ऀ-ॿ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Collapses doubled vowels / letters so "badaam" ≈ "badam", "kajoo" ≈ "kaju". */
const loose = (s: string) => s.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(.)\1+/g, '$1');

function expand(term: string): string[] {
  const t = norm(term);
  const out = new Set([t, loose(t)]);
  for (const g of SEARCH_SYNONYMS) if (g.some((w) => w === t || loose(w) === loose(t) || (t.length >= 4 && w.startsWith(t)))) g.forEach((w) => out.add(norm(w)));
  return [...out].filter(Boolean);
}

export interface Searchable {
  name: string;
  nameHi?: string | null;
  brand?: string | null;
  category?: string | null;
  categoryLabel?: string | null;
}

/** 0 = no match; higher = better. Every word of the query must match something. */
export function searchScore(item: Searchable, query: string): number {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return 1;
  const hay = norm([item.name, item.nameHi ?? '', item.brand ?? '', item.categoryLabel ?? ''].join(' '));
  const hayLoose = loose(hay);
  const name = norm(item.name);
  let score = 0;
  for (const w of words) {
    let best = 0;
    for (const e of expand(w)) {
      if (name.startsWith(e)) best = Math.max(best, 6);
      else if (new RegExp(`\\b${e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay)) best = Math.max(best, 4);
      else if (hay.includes(e) || hayLoose.includes(loose(e))) best = Math.max(best, 2);
    }
    if (!best) return 0;
    score += best;
  }
  return score;
}

/** Items matching the query, best first (ties keep the given order). */
export function searchItems<T>(items: T[], query: string, get: (t: T) => Searchable): T[] {
  if (!norm(query)) return items;
  return items
    .map((t, i) => ({ t, i, s: searchScore(get(t), query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.t);
}

/** Remembers the last few searches (most recent first, no duplicates). */
export function pushRecentSearch(list: string[], q: string, max = 6): string[] {
  const t = q.trim().slice(0, 40);
  if (t.length < 2) return list;
  return [t, ...list.filter((x) => norm(x) !== norm(t))].slice(0, max);
}
