import type { Metadata } from 'next';
import { HomePage } from '@/components/home/home-page';
import { APP_NAME } from '@/lib/constants';

export const metadata: Metadata = {
  title: { absolute: `${APP_NAME} — customers, sales and issues in one place` },
  description: 'Customer care CRM for a clothing e-commerce business: one customer profile, linked sales and issues, bulk Excel/CSV import and automatic COD.',
};

export default function Home() {
  return <HomePage />;
}
