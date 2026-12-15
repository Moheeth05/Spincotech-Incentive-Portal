'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { canViewInvoices, roleLabel } from '@/lib/roles';
import { formatDate, greeting } from '@/lib/format';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import UserAvatar from '@/components/ui/UserAvatar';
import { buttonClasses } from '@/components/ui/Button';
import InvoicesDashboard from '@/components/invoices/InvoicesDashboard';
import PageHeader, { PageContainer } from './PageHeader';

/**
 * Role-based home page. Staff roles (see INVOICE_VIEWER_ROLES) get the invoice dashboard;
 * customers get their account card. User statistics now live on the Users page.
 */
export default function DashboardHome() {
  const { user } = useAuth();

  if (!user) {
    return (
      <PageContainer>
        <SkeletonBlock className="h-8 w-56 mb-2" />
        <SkeletonBlock className="h-4 w-80 mb-8" />
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-[118px] rounded-2xl" />
          ))}
        </div>
      </PageContainer>
    );
  }

  if (canViewInvoices(user.role)) return <InvoicesDashboard scope="matched" />;

  const firstName = (user.name || '').split(' ')[0];
  return (
    <PageContainer>
      <PageHeader
        title={
          <>
            {greeting()}
            {firstName && <span className="text-orange-600">, {firstName}</span>}
          </>
        }
        description="Welcome to the Spinco Incentive Portal."
      />
      <Card className="animate-rise p-6 flex flex-col sm:flex-row sm:items-center gap-5 max-w-3xl">
        <UserAvatar name={user.name || user.email} size="lg" />
        <div className="flex-1 min-w-0">
          <p className="text-lg font-semibold text-gray-900 m-0 truncate">{user.name || user.email}</p>
          <p className="text-sm text-gray-500 m-0 truncate">{user.email}</p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <Badge tone="accent">{roleLabel(user.role)}</Badge>
            <span className="text-xs text-gray-500">Member since {formatDate(user.createdAt)}</span>
          </div>
        </div>
        <Link href="/dashboard/profile" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
          View profile
        </Link>
      </Card>
    </PageContainer>
  );
}
