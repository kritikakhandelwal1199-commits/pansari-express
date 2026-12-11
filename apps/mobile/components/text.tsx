/**
 * Text and TextInput that follow the Hindi / English switch. Every screen imports these instead of the
 * react-native ones, so plain string children (and placeholders) are translated with the shared dictionary.
 * Numbers, product names and anything the dictionary doesn't know stay as they are.
 */
import * as React from 'react';
import { Pressable, Text as RNText, TextInput as RNTextInput } from 'react-native';
import { featureOn, translate, type Lang } from '@pansari/shared';
import { useLang } from '@/lib/lang';

function tr(lang: Lang, c: React.ReactNode): React.ReactNode {
  if (typeof c === 'string') return translate(lang, c);
  if (Array.isArray(c)) {
    // Join plain text pieces first so "Only ", 3, " left" can match a pattern; otherwise translate piece by piece.
    if (c.every((x) => typeof x === 'string' || typeof x === 'number')) {
      const joined = c.join('');
      const t = translate(lang, joined);
      if (t !== joined) return t;
    }
    return c.map((x, i) => (typeof x === 'string' ? <React.Fragment key={i}>{translate(lang, x)}</React.Fragment> : x));
  }
  return c;
}

// React 19: `ref` arrives as a normal prop and is passed straight through.
export function Text({ children, ...p }: React.ComponentProps<typeof RNText>) {
  const { lang } = useLang();
  return <RNText {...p}>{lang === 'en' ? children : tr(lang, children)}</RNText>;
}

export function TextInput({ placeholder, ...p }: React.ComponentProps<typeof RNTextInput>) {
  const { lang } = useLang();
  return <RNTextInput placeholder={placeholder && lang !== 'en' ? translate(lang, placeholder) : placeholder} {...p} />;
}

/** "हिं / EN" switch for headers and the account screen. */
export function LangSwitch() {
  const { lang, setLang } = useLang();
  if (!featureOn('hindi')) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें'} onPress={() => setLang(lang === 'hi' ? 'en' : 'hi')} className="h-9 min-w-9 items-center justify-center rounded-xl border border-line bg-surface px-2">
      <RNText className="text-[13px] font-extrabold text-ink">{lang === 'hi' ? 'EN' : 'हिं'}</RNText>
    </Pressable>
  );
}
