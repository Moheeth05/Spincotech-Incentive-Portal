import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE_NAME } from '@/lib/auth';
import { verifySessionEdge } from '@/lib/auth-edge';
import { canManageInvoices, canViewInvoices } from '@/lib/roles';

// Pages a logged-out visitor may open. Everything else sends them to /login.
const GUEST_ONLY_PATHS = ['/login', '/register', '/forgot-password', '/verify-otp'];

// Only superAdmins get the full portal. Every other signed-in role sees the
// dashboard home and their own profile.
const NON_SUPER_ADMIN_PATHS = ['/dashboard', '/dashboard/profile'];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const token = req.cookies.get(COOKIE_NAME)?.value;
  const session = token ? await verifySessionEdge(token) : null;

  if (GUEST_ONLY_PATHS.includes(pathname)) {
    if (session && pathname !== '/verify-otp') {
      return NextResponse.redirect(new URL('/dashboard', req.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  if (pathname === '/' || pathname === '/profile') {
    return NextResponse.redirect(new URL(pathname === '/' ? '/dashboard' : '/dashboard/profile', req.url));
  }

  // Invoice viewers may open the Monthly Sales Register; invoice managers (accounts) also the Uploads
  // page (old /dashboard/sheets redirects there) and the master dashboards.
  const allowed = [
    ...NON_SUPER_ADMIN_PATHS,
    // Salespeople work from the Dashboard and My Claims, not the full register.
    ...(canViewInvoices(session.role) && session.role !== 'sales' ? ['/dashboard/sales-register'] : []),
    ...(session.role === 'sales' ? ['/dashboard/claims'] : []),
    ...(canManageInvoices(session.role) ? ['/dashboard/uploads', '/dashboard/sheets', '/dashboard/employees', '/dashboard/parts'] : []),
  ];
  if (session.role !== 'superAdmin' && pathname.startsWith('/dashboard') && !allowed.includes(pathname)) {
    return NextResponse.redirect(new URL('/dashboard', req.url));
  }

  return NextResponse.next();
}

export const config = {
  // Every page, but not API routes, Next internals, or files with an extension (public assets like /logo.png).
  matcher: ['/((?!api|_next/static|_next/image|.*\\..*).*)'],
};
