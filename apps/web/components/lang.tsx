'use client';
/**
 * Hindi / English for the whole web app.
 *
 * The pages are written in English. When Hindi is on, a MutationObserver swaps the text of every text node
 * (and placeholder / aria-label / title attributes) using the shared dictionary. Only text values are changed,
 * never the DOM structure, so React keeps working; it sets English again on its own updates and the observer
 * translates that too. Text the dictionary doesn't know stays English. Mark an area data-no-translate to skip it.
 */
import * as React from 'react';
import { featureOn, LANG_KEY, normaliseLang, translate, type Lang } from '@pansari/shared';
import { cn } from '@/lib/utils';

const Ctx = React.createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
export const useLang = () => React.useContext(Ctx);
/** For strings built in code (toasts, confirm text): t('Saved'). */
export function useT() {
  const { lang } = useLang();
  return React.useCallback((s: string) => translate(lang, s), [lang]);
}

const ATTRS = ['placeholder', 'aria-label', 'title'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.hasAttribute('data-no-translate') || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

class DomTranslator {
  private orig = new WeakMap<Node, string>();
  private set = new WeakMap<Node, string>();
  private attrOrig = new WeakMap<Element, Record<string, string>>();
  private obs: MutationObserver | null = null;
  constructor(private lang: Lang) {}

  private text(n: Text) {
    const v = n.nodeValue ?? '';
    if (this.set.get(n) === v) return;
    this.orig.set(n, v);
    const t = translate(this.lang, v);
    if (t !== v) {
      this.set.set(n, t);
      n.nodeValue = t;
    } else this.set.delete(n);
  }
  private attrs(el: Element) {
    let o = this.attrOrig.get(el);
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v == null) continue;
      if (!o) this.attrOrig.set(el, (o = {}));
      if (o[`${a}:set`] === v) continue;
      o[a] = v;
      const t = translate(this.lang, v);
      if (t !== v) {
        o[`${a}:set`] = t;
        el.setAttribute(a, t);
      }
    }
  }
  private walk(root: Node) {
    if (root.nodeType === Node.TEXT_NODE) {
      if (!skipped(root.parentElement)) this.text(root as Text);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE && skipped(root as Element)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (SKIP.has((n as Element).tagName) || (n as Element).hasAttribute('data-no-translate')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    if (root.nodeType === Node.ELEMENT_NODE) this.attrs(root as Element);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) this.text(n as Text);
      else this.attrs(n as Element);
    }
  }
  start() {
    if (this.lang === 'en') return;
    this.walk(document.body);
    this.obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') {
          if (!skipped(m.target.parentElement)) this.text(m.target as Text);
        } else if (m.type === 'attributes') {
          if (!skipped(m.target as Element)) this.attrs(m.target as Element);
        } else m.addedNodes.forEach((n) => this.walk(n));
      }
    });
    this.obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  }
  /** Puts the English back (switching Hindi → English without a reload). */
  stop() {
    this.obs?.disconnect();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) {
        const o = this.orig.get(n);
        if (o !== undefined && this.set.get(n) === n.nodeValue) n.nodeValue = o;
      } else {
        const o = this.attrOrig.get(n as Element);
        if (o) for (const a of ATTRS) if (o[a] !== undefined && (n as Element).getAttribute(a) === o[`${a}:set`]) (n as Element).setAttribute(a, o[a]!);
      }
    }
  }
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = React.useState<Lang>('en');
  React.useEffect(() => {
    try {
      setLangState(normaliseLang(localStorage.getItem(LANG_KEY)));
    } catch {}
  }, []);
  React.useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
    if (lang === 'en' || !featureOn('hindi')) return;
    const t = new DomTranslator(lang);
    t.start();
    return () => t.stop();
  }, [lang]);
  const setLang = React.useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {}
  }, []);
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

/** "हिं / EN" switch for headers. */
export function LangSwitch({ className }: { className?: string }) {
  const { lang, setLang } = useLang();
  if (!featureOn('hindi')) return null;
  return (
    <button
      type="button"
      data-no-translate
      onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}
      aria-label={lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें'}
      className={cn('grid h-10 min-w-10 shrink-0 place-items-center rounded-xl border border-line px-2 text-[13px] font-extrabold', className)}
    >
      {lang === 'hi' ? 'EN' : 'हिं'}
    </button>
  );
}
