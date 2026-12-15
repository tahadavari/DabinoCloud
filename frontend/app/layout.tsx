import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/vazirmatn/wght.css';
import { deskTitle } from '../lib/branding';
import { LocaleProvider } from '../lib/locale';
import './styles.css';

async function getLocale() {
  return (await cookies()).get('desk_locale')?.value === 'fa' ? 'fa' : 'en';
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: deskTitle(locale),
    description: locale === 'fa' ? 'مدیریت زیرساخت و صورتحساب ابری' : 'Cloud infrastructure and billing administration',
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return <html lang={locale} dir={locale === 'fa' ? 'rtl' : 'ltr'}><body>
    <LocaleProvider initial={locale}>{children}</LocaleProvider>
  </body></html>;
}
