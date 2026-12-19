import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import { Navbar } from '@/components/Navbar';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { AuroraGridBackground } from '@/components/motion/AuroraGridBackground';

export const metadata: Metadata = {
  title: 'ConceptCleared — JEE Main & Advanced LMS',
  description: 'Protected JEE study notes, structured courses, and server-authoritative CBT test series.',
  applicationName: 'ConceptCleared',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'ConceptCleared',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
    { media: '(prefers-color-scheme: dark)', color: '#030712' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans text-slate-900 antialiased dark:text-slate-100">
        <AuroraGridBackground />
        <AuthProvider>
          <Navbar />
          <main className="mx-auto max-w-7xl px-4 pb-24 pt-7 sm:px-6 md:pb-12">{children}</main>
          <MobileBottomNav />
        </AuthProvider>
      </body>
    </html>
  );
}
