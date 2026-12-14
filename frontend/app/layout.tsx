import type { Metadata } from 'next';
import '@fontsource-variable/geist/wght.css';
import './styles.css';

export const metadata: Metadata = { title: 'Mini-Cloud Billing Desk', description: 'Cloud infrastructure and billing administration' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
