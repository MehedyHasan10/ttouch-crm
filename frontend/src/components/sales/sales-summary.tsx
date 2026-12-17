'use client';

import { BadgePercent, Banknote, Calculator, HandCoins, Package, ShoppingBag, Users } from 'lucide-react';
import { formatCurrency, formatNumber } from '@/lib/format';
import { StatCard } from '@/components/shared/stat-card';
import type { SalesSummary } from '@/types/api';

/** Totals for the sales matching the current search and filters. */
export function SalesSummaryCards({ summary, loading }: { summary?: SalesSummary; loading?: boolean }) {
  const busy = loading || !summary;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
      <StatCard label="Orders" icon={ShoppingBag} loading={busy} value={formatNumber(summary?.orders)} hint="Invoices in this view" />
      <StatCard label="Customers" icon={Users} loading={busy} value={formatNumber(summary?.customers)} hint="Distinct buyers" />
      <StatCard label="Quantity" icon={Package} loading={busy} value={formatNumber(summary?.quantity)} hint="Items sold" />
      <StatCard
        label="Order value"
        icon={Banknote}
        loading={busy}
        value={formatCurrency(summary?.totalPrice)}
        hint={summary ? `DC ${formatCurrency(summary.totalDc)}` : undefined}
      />
      <StatCard
        label="Total COD"
        icon={HandCoins}
        loading={busy}
        value={formatCurrency(summary?.totalCod)}
        hint={summary ? `Advance ${formatCurrency(summary.totalAdvance)}` : undefined}
      />
      <StatCard label="Total discount" icon={BadgePercent} loading={busy} value={formatCurrency(summary?.totalDiscount)} />
      <StatCard label="Average order value" icon={Calculator} loading={busy} value={formatCurrency(summary?.averageOrderValue)} hint="Price per order" />
    </div>
  );
}
