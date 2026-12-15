'use client';

import { useAuth } from '@/components/AuthProvider';
import { canViewInvoices } from '@/lib/roles';
import InvoicesDashboard from '@/components/invoices/InvoicesDashboard';
import EmptyState from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/dashboard/PageHeader';

// Every row of the month's Sales Register, whether or not its part is in the Part Number Master.
export default function SalesRegisterPage() {
  const { user } = useAuth();
  if (user && !canViewInvoices(user.role)) {
    return (
      <PageContainer>
        <EmptyState title="Not available" description="Your role can’t view the Sales Register." />
      </PageContainer>
    );
  }
  return <InvoicesDashboard scope="all" />;
}
