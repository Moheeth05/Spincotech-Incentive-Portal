import type { ReactNode } from 'react';
import { canManageInvoices, canViewInvoices, type UserRole } from '@/lib/roles';

// Navigation shared by the sidebar, the breadcrumbs and the Ctrl+K command palette.

export function Icon({ children, size = 20, className = '' }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

export const icons = {
  home: <Icon><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" /></Icon>,
  users: <Icon><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Icon>,
  userPlus: <Icon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></Icon>,
  customers: <Icon><path d="M3 21h18M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6M9 10h.01M15 10h.01" /></Icon>,
  user: <Icon><path d="M20 21a8 8 0 0 0-16 0" /><circle cx="12" cy="7" r="4" /></Icon>,
  logout: <Icon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Icon>,
  search: <Icon><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></Icon>,
  chevronDown: <Icon size={16}><path d="m6 9 6 6 6-6" /></Icon>,
  chevronRight: <Icon size={14}><path d="m9 18 6-6-6-6" /></Icon>,
  sidebar: <Icon><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /></Icon>,
  menu: <Icon size={22}><path d="M3 6h18M3 12h18M3 18h18" /></Icon>,
  close: <Icon size={22}><path d="M18 6 6 18M6 6l12 12" /></Icon>,
  parts: <Icon><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5M12 13v8" /></Icon>,
  register: <Icon><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2Z" /><path d="M8 7h8M8 11h8M8 15h5" /></Icon>,
  claims: <Icon><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></Icon>,
  sheet: <Icon><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></Icon>,
  theme: <Icon><circle cx="12" cy="12" r="9" /><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" /></Icon>,
};

export interface NavLeaf {
  label: string;
  href: string;
  icon: ReactNode;
}

export interface NavGroup {
  label: string;
  icon: ReactNode;
  children: NavLeaf[];
}

export type NavItem = NavLeaf | NavGroup;

export interface NavSection {
  title: string;
  items: NavItem[];
}

export function isGroup(item: NavItem): item is NavGroup {
  return 'children' in item;
}

const HOME: NavLeaf = { label: 'Dashboard', href: '/dashboard', icon: icons.home };
const SALES_REGISTER: NavLeaf = { label: 'Monthly Sales Register', href: '/dashboard/sales-register', icon: icons.register };
const CLAIMS: NavLeaf = { label: 'My Claims', href: '/dashboard/claims', icon: icons.claims };
const UPLOADS: NavLeaf = { label: 'Uploads', href: '/dashboard/uploads', icon: icons.sheet };
const EMPLOYEES: NavLeaf = { label: 'Employee Master', href: '/dashboard/employees', icon: icons.customers };
const PARTS: NavLeaf = { label: 'Part Number Master', href: '/dashboard/parts', icon: icons.parts };
const PROFILE: NavLeaf = { label: 'My Profile', href: '/dashboard/profile', icon: icons.user };

// Users is a single link; All Users / Customers / Create User are tabs on the Users page itself.
const USERS: NavLeaf = { label: 'Users', href: '/dashboard/users', icon: icons.users };

// Invoice viewers get the Monthly Sales Register; invoice managers (superAdmin, accounts) also get the
// master dashboards and Uploads (its own section, above Management). Only superAdmins get user
// management. All of it is enforced again in proxy.ts and the API routes.
export function navForRole(role: UserRole | undefined): NavSection[] {
  const manager = canManageInvoices(role);
  const overview = [HOME, ...(role === 'sales' ? [CLAIMS] : []), ...(canViewInvoices(role) && role !== 'sales' ? [SALES_REGISTER] : []), ...(manager ? [EMPLOYEES, PARTS] : [])];
  const sections: NavSection[] = [{ title: 'Overview', items: overview }];
  if (manager) sections.push({ title: 'Data', items: [UPLOADS] });
  if (role === 'superAdmin') sections.push({ title: 'Management', items: [USERS] });
  sections.push({ title: 'Account', items: [PROFILE] });
  return sections;
}

export function flattenNav(sections: NavSection[]): NavLeaf[] {
  return sections.flatMap((s) => s.items.flatMap((item) => (isGroup(item) ? item.children : [item])));
}

// Breadcrumb trail for the current path. Unknown paths fall back to just "Dashboard".
const CRUMBS: Record<string, { label: string; href?: string }[]> = {
  '/dashboard': [{ label: 'Dashboard' }],
  '/dashboard/users': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Users' }],
  '/dashboard/create-user': [
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Users', href: '/dashboard/users' },
    { label: 'Create User' },
  ],
  '/dashboard/uploads': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Uploads' }],
  '/dashboard/employees': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Employee Master' }],
  '/dashboard/sales-register': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Monthly Sales Register' }],
  '/dashboard/claims': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Claims' }],
  '/dashboard/parts': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Part Number Master' }],
  '/dashboard/profile': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Profile' }],
};

export function breadcrumbsFor(pathname: string) {
  return CRUMBS[pathname] ?? [{ label: 'Dashboard', href: '/dashboard' }];
}
