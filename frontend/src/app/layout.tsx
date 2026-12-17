import type { Metadata, Viewport } from 'next';
import { AppProviders } from '@/providers/app-providers';
import { APP_NAME } from '@/lib/constants';
import './globals.css';

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: 'Customer, sales and issue management for a clothing e-commerce business.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fafbfd' },
    { media: '(prefers-color-scheme: dark)', color: '#16181f' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        style={
          {
            '--font-sans': "'Inter', 'Segoe UI', 'Noto Sans Bengali', 'Hind Siliguri', system-ui, -apple-system, sans-serif",
            '--font-mono': "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
          } as React.CSSProperties
        }
        className="font-sans"
      >
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
