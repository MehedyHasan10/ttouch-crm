'use client';

import * as React from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Calculator,
  FileSpreadsheet,
  GitMerge,
  History,
  LayoutDashboard,
  LifeBuoy,
  LockKeyhole,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Store,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { authService } from '@/services/modules';
import { ME_QUERY_KEY } from '@/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/layout/theme-toggle';

// Three.js only runs in the browser; keep it out of the server render and other pages' bundles.
const HeroScene = dynamic(() => import('./hero-scene'), {
  ssr: false,
  loading: () => <div className="size-full" />,
});

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: FileSpreadsheet, title: 'Main Data Management', text: 'The familiar 18-column sheet, now a live grid: inline editing, frozen and resizable columns, filters and exports.' },
  { icon: Users, title: 'One profile per customer', text: 'Repeat buyers keep a single Customer ID with every order, issue, address and phone number in one history.' },
  { icon: ShoppingBag, title: 'Sales', text: 'Every invoice stored once, linked to its customer, with the original delivery address preserved.' },
  { icon: LifeBuoy, title: 'Issue tracking', text: 'Complaints linked to the customer and invoice, with status, priority, assignee and resolution.' },
  { icon: Upload, title: 'Bulk upload', text: 'Excel or CSV with column mapping and a preview of exactly what will be created, updated or skipped.' },
  { icon: BarChart3, title: 'Dashboard & reports', text: 'Orders, COD, districts and issues at a glance, plus exportable reports by period and region.' },
  { icon: ShieldCheck, title: 'Roles & permissions', text: 'Decide who can view, edit, delete, import or export in each module.' },
  { icon: History, title: 'Full activity history', text: 'Every change records who did it and what changed — per customer and across the system.' },
];

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Upload, title: 'Upload your existing sheet', text: 'Title rows are skipped, columns are matched automatically and a preview shows every row before anything is saved.' },
  { icon: Phone, title: 'Customers are matched, not duplicated', text: '017…, +88017… and 88017… are the same number. Conflicting IDs are flagged for review, never merged silently.' },
  { icon: LayoutDashboard, title: 'Work from one place', text: 'Search any phone, invoice or Customer ID and see the full story: orders, issues, addresses and activity.' },
];

function SceneLegend() {
  const items = [
    { label: 'Customers', color: 'var(--chart-1)' },
    { label: 'Sales', color: 'var(--chart-2)' },
    { label: 'Issues', color: 'var(--chart-3)' },
  ];
  return (
    <div className="bg-background/70 text-muted-foreground flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full border px-4 py-1.5 text-xs backdrop-blur">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <ArrowRight className="size-3" />
        <span className="text-foreground font-medium">one central database</span>
      </span>
    </div>
  );
}

export function HomePage() {
  // Signed-in visitors get a shortcut straight to the dashboard.
  const { data: user } = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => authService.me().then((r) => r.data),
    retry: false,
    staleTime: 5 * 60_000,
    meta: { silent: true },
  });
  const primaryHref = user ? '/dashboard' : '/login';
  const primaryLabel = user ? 'Open dashboard' : 'Sign in';

  return (
    <div className="bg-background relative min-h-dvh overflow-x-clip">
      {/* Soft backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[820px] opacity-70"
        style={{
          background: 'radial-gradient(60% 55% at 72% 30%, color-mix(in oklch, var(--primary) 16%, transparent), transparent 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[820px] opacity-[0.35] [mask-image:linear-gradient(to_bottom,black,transparent)]"
        style={{
          backgroundImage: 'linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <header className="bg-background/70 supports-[backdrop-filter]:bg-background/55 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-lg">
              <Store className="size-4" />
            </span>
            <span className="text-sm font-semibold">{user?.organizationName || 'Centralized CRM'}</span>
          </Link>
          <nav className="text-muted-foreground hidden items-center gap-6 text-sm md:flex">
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-foreground">
              How it works
            </a>
            <a href="#security" className="hover:text-foreground">
              Security
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button asChild size="sm">
              <Link href={primaryHref}>
                {user ? <LayoutDashboard /> : <LockKeyhole />}
                {primaryLabel}
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="relative">
        {/* Hero */}
        <section className="mx-auto grid max-w-7xl items-center gap-6 px-4 pt-10 pb-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-16 lg:pb-20">
          <div className="relative z-10 flex flex-col items-start gap-6">
            <span className="bg-background/80 text-muted-foreground inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
              <span className="bg-success size-1.5 rounded-full" />
              Customer Care CRM for clothing e-commerce
            </span>
            <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              Every customer, order and issue — <span className="text-primary">in one place.</span>
            </h1>
            <p className="text-muted-foreground max-w-xl text-base text-pretty sm:text-lg">
              Centralized CRM replaces the Google Sheets support system with one database. Each customer gets a single profile, every invoice and complaint is linked to it, and COD is calculated for you.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href={primaryHref}>
                  {primaryLabel}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href="#features">Explore features</a>
              </Button>
            </div>
            <ul className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {['Excel & CSV import', 'Bangladeshi phone matching', 'Role-based access', 'Light & dark mode'].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <span className="bg-primary/60 size-1 rounded-full" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative flex flex-col items-center">
            <div className="relative h-[340px] w-full sm:h-[440px] lg:h-[540px]">
              <HeroScene className="absolute inset-0" />
            </div>
            <SceneLegend />
          </div>
        </section>

        {/* Spreadsheet → database example */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="bg-card grid gap-6 rounded-2xl border p-6 shadow-xs sm:p-8 lg:grid-cols-[1fr_auto_1.4fr] lg:items-center">
            <div>
              <p className="text-primary text-xs font-semibold tracking-wider uppercase">Example · 30-row sample sheet</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight">From rows to relationships</h2>
              <p className="text-muted-foreground mt-2 text-sm">
                The same customer appears on many rows of a sheet. The CRM recognises them — even when the phone number is typed differently — and builds one history.
              </p>
            </div>
            <div className="hidden lg:flex">
              <ArrowRight className="text-muted-foreground size-6" />
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { value: '30', label: 'sheet rows' },
                { value: '13', label: 'customer profiles' },
                { value: '30', label: 'linked orders' },
                { value: '9', label: 'tracked issues' },
              ].map((s) => (
                <div key={s.label} className="bg-muted/50 rounded-xl border p-4">
                  <dt className="text-muted-foreground text-xs">{s.label}</dt>
                  <dd className="mt-1 text-3xl font-semibold tracking-tight tabular">{s.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-primary text-xs font-semibold tracking-wider uppercase">Features</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Separate modules, one source of truth</h2>
            <p className="text-muted-foreground mt-3">Customers, sales and issues are managed independently but always stay connected, so nothing is copied twice.</p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-card group rounded-xl border p-5 shadow-xs transition-colors hover:border-primary/40">
                <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                  <f.icon className="size-4.5" />
                </span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="bg-muted/40 scroll-mt-16 border-y">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-primary text-xs font-semibold tracking-wider uppercase">How it works</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Move from the sheet in an afternoon</h2>
            </div>
            <ol className="mt-10 grid gap-4 lg:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="bg-card relative rounded-xl border p-6 shadow-xs">
                  <div className="flex items-center gap-3">
                    <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-full text-sm font-semibold">{i + 1}</span>
                    <s.icon className="text-muted-foreground size-5" />
                  </div>
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{s.text}</p>
                </li>
              ))}
            </ol>

            <div className="bg-card mt-6 flex flex-col gap-4 rounded-xl border p-6 shadow-xs md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-3">
                <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                  <Calculator className="size-4.5" />
                </span>
                <div>
                  <p className="font-semibold">COD is always calculated, never typed</p>
                  <p className="text-muted-foreground text-sm">Checked again on the server, with exact decimal arithmetic.</p>
                </div>
              </div>
              <div className="font-mono text-sm tabular sm:text-base">
                <span className="text-muted-foreground">COD = Price + DC − Advance − Discount</span>
                <span className="mt-1 block">
                  ৳2,400 + ৳60 − ৳0 − ৳100 = <span className="text-primary font-semibold">৳2,360</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-primary text-xs font-semibold tracking-wider uppercase">Security</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">Built for a team that shares customer data</h2>
              <p className="text-muted-foreground mt-3">Customer phone numbers and addresses are personal data. Access is limited by role and every change can be traced.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {[
                { icon: LockKeyhole, title: 'Secure sign-in', text: 'Hashed passwords, account lockout and sessions you can sign out remotely.' },
                { icon: ShieldCheck, title: 'Per-action permissions', text: 'Executives can enter data without being able to delete or export it.' },
                { icon: GitMerge, title: 'No silent merges', text: 'Conflicting records are flagged; merges are previewed and recorded.' },
                { icon: History, title: 'Audit trail', text: 'Who changed what, when — including before and after values.' },
              ].map((item) => (
                <li key={item.title} className="bg-card rounded-xl border p-5 shadow-xs">
                  <item.icon className="text-primary size-5" />
                  <p className="mt-3 font-semibold">{item.title}</p>
                  <p className="text-muted-foreground mt-1 text-sm">{item.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Call to action */}
        <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
          <div className="bg-primary text-primary-foreground relative overflow-hidden rounded-2xl px-6 py-12 text-center sm:px-12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-25"
              style={{ background: 'radial-gradient(50% 80% at 50% 0%, white, transparent 70%)' }}
            />
            <h2 className="relative text-3xl font-semibold tracking-tight text-balance">{user ? `Welcome back, ${user.name.split(' ')[0]}` : 'Ready to get started?'}</h2>
            <p className="relative mx-auto mt-3 max-w-xl opacity-85">
              {user ? 'Pick up where you left off.' : 'Sign in with the account your administrator created for you.'}
            </p>
            <Button asChild size="lg" variant="secondary" className="relative mt-6">
              <Link href={primaryHref}>
                {primaryLabel}
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} Centralized CRM · For internal use</p>
          <p>Customers · Sales · Issues — one database</p>
        </div>
      </footer>
    </div>
  );
}
