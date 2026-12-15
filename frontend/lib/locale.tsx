'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { persian } from './persian';

export type Locale = 'en' | 'fa';
type Values = Record<string, string | number>;
type Translate = (message: string, values?: Values) => string;
const messages = new Map(Object.entries(persian));

export function translate(locale: Locale, message: string, values?: Values) {
  const template = locale === 'fa' ? messages.get(message) ?? messages.get(message.toLowerCase()) ?? message : message;
  return values ? template.replace(/\{(\w+)\}/g, (token, key: string) => String(values[key] ?? token)) : template;
}

const english: Translate = (message, values) => translate('en', message, values);
const LocaleContext = createContext({ locale: 'en' as Locale, t: english, setLocale: (_locale: Locale) => { void _locale; } });

export function LocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, update] = useState(initial);
  const t: Translate = (message, values) => translate(locale, message, values);

  function setLocale(next: Locale) {
    document.documentElement.lang = next;
    document.documentElement.dir = next === 'fa' ? 'rtl' : 'ltr';
    document.title = next === 'fa' ? 'مینی‌کلاد | میز صورتحساب' : 'Mini-Cloud Billing Desk';
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `desk_locale=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    update(next);
  }

  return <LocaleContext.Provider value={{ locale, t, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}

export function LanguageSwitch() {
  const { locale, setLocale, t } = useLocale();
  return <button type="button" className="button secondary language-switch"
    aria-label={`${t('Language')}: ${locale === 'fa' ? 'English' : 'فارسی'}`}
    lang={locale === 'fa' ? 'en' : 'fa'} dir={locale === 'fa' ? 'ltr' : 'rtl'}
    onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}>
    {locale === 'fa' ? 'English' : 'فارسی'}
  </button>;
}
