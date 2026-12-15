import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/components/AuthProvider';
import { FloatingThemeToggle, THEME_INIT_SCRIPT } from '@/components/ThemeToggle';

// Self-hosted by next/font (no request to Google at runtime). Exposed as --font-inter; globals.css
// points the app font (--sans / --heading) and Tailwind's font-sans at it.
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Spinco Incentive Portal',
  description: 'Spinco Incentive Portal',
  icons: { icon: '/logo.png' },
  verification: {
    other: {
      'norton-safeweb-site-verification':
        'HEZVTMYHD23CYZELH2EKX0-SR83OFMTQAQEOLYMHPYG32TKB5DUUZESNTIGP2T2-WXJL0P8I07-AO7QQQRH5NWJWVO7VIH-X85T1IY0BO9-S3F5NRHDL4S1QLQ5H2VE2',
    },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is rewritten by THEME_INIT_SCRIPT before first paint, hence suppressHydrationWarning.
    <html lang="en" className={`${inter.variable} scroll-smooth`} data-theme="light" suppressHydrationWarning>
      <head>
        {/* Runs before first paint. Some browser extensions rewrite the first <head> script (its src and
            content) before React loads; the script has already run by then, so mismatches are ignored. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} suppressHydrationWarning />
      </head>
      <body>
        <AuthProvider>
          <div className="app-shell">
            <main className="flex-1 flex flex-col">{children}</main>
          </div>
          <FloatingThemeToggle />
        </AuthProvider>
      </body>
    </html>
  );
}
