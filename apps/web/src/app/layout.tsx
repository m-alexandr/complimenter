import './global.css';
import type { Metadata } from 'next';
import { AppShell } from '@/components/app-shell';

// Every screen is session-dependent; nothing is prerenderable at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Комплименты',
  description: 'Тёплые комплименты близким людям по расписанию',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
