/** Hindi / English on the phone. The choice is kept on the device (same key as the web app). */
import * as React from 'react';
import { featureOn, LANG_KEY, normaliseLang, translate, type Lang } from '@pansari/shared';
import { useData } from './data';

const Ctx = React.createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
export const useLang = () => React.useContext(Ctx);
export function useT() {
  const { lang } = useLang();
  return React.useCallback((s: string) => translate(lang, s), [lang]);
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const { storage } = useData();
  const [lang, setLangState] = React.useState<Lang>(() => (featureOn('hindi') ? normaliseLang(storage.getItem(LANG_KEY)) : 'en'));
  const setLang = React.useCallback(
    (l: Lang) => {
      setLangState(l);
      storage.setItem(LANG_KEY, l);
    },
    [storage],
  );
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}
