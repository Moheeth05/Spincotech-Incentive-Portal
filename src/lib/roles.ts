// Single source of truth for user roles. Safe to import from client components, API routes and proxy.ts.

export const USER_ROLES = [
  'superAdmin',
  'admin',
  'customer',
  'sales',
  'accounts',
  'regionalSalesManager',
  'nationalRegionManager',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

// Roles a superAdmin can hand out from the dashboard. New superAdmins are deliberately not creatable there.
export const CREATABLE_ROLES = [
  'admin',
  'customer',
  'sales',
  'accounts',
  'regionalSalesManager',
  'nationalRegionManager',
] as const satisfies readonly UserRole[];

export type CreatableRole = (typeof CREATABLE_ROLES)[number];

export const ROLE_LABELS: Record<UserRole, string> = {
  superAdmin: 'Super Admin',
  admin: 'Admin',
  customer: 'Customer',
  sales: 'Sales',
  accounts: 'Accounts',
  regionalSalesManager: 'Regional Sales Manager',
  nationalRegionManager: 'National Region Manager',
};

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function isCreatableRole(value: unknown): value is CreatableRole {
  return typeof value === 'string' && (CREATABLE_ROLES as readonly string[]).includes(value);
}

export function roleLabel(role: string | undefined | null): string {
  return role && isUserRole(role) ? ROLE_LABELS[role] : role || '';
}

// ---- Invoice dashboard access --------------------------------------------------------------------
// Uploading / replacing / deleting invoice sheets and documents.
export const INVOICE_MANAGER_ROLES = ['superAdmin', 'accounts'] as const satisfies readonly UserRole[];
// Viewing and downloading. Customers are deliberately excluded: the sheets cover every customer.
export const INVOICE_VIEWER_ROLES = [
  'superAdmin',
  'accounts',
  'admin',
  'sales',
  'regionalSalesManager',
  'nationalRegionManager',
] as const satisfies readonly UserRole[];

export function canManageInvoices(role: string | undefined | null): boolean {
  return !!role && (INVOICE_MANAGER_ROLES as readonly string[]).includes(role);
}

export function canViewInvoices(role: string | undefined | null): boolean {
  return !!role && (INVOICE_VIEWER_ROLES as readonly string[]).includes(role);
}
