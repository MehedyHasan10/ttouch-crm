'use client';

import * as React from 'react';
import Link from 'next/link';
import { Store } from 'lucide-react';
import { APP_NAME } from '@/lib/constants';
import { ThemeToggle } from './theme-toggle';

const SECTIONS = [
  { id: 'features', label: 'Features' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'security', label: 'Security' },
];

/**
 * Header for the public pages (home and sign-in).
 * `sectionBase` is '' on the home page (in-page links) and '/' elsewhere (links back to the home page sections).
 */
export function SiteHeader({
  brandName = APP_NAME,
  action,
  sectionBase = '',
}: {
  brandName?: string;
  action?: React.ReactNode;
  sectionBase?: '' | '/';
}) {
  return (
    <header className="bg-background/70 supports-[backdrop-filter]:bg-background/55 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <Store className="size-4" />
          </span>
          <span className="text-sm font-semibold">{brandName}</span>
        </Link>
        <nav className="text-muted-foreground hidden items-center gap-6 text-sm md:flex" aria-label="Main">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`${sectionBase}#${s.id}`} className="hover:text-foreground">
              {s.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {action}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ brandName = APP_NAME }: { brandName?: string }) {
  return (
    <footer className="border-t">
      <div className="text-muted-foreground mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          © {new Date().getFullYear()} {brandName} · For internal use
        </p>
        <p>Customers · Sales · Issues — one database</p>
      </div>
    </footer>
  );
}
