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
