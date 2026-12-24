import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import { Navbar } from '@/components/Navbar';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { AuroraGridBackground } from '@/components/motion/AuroraGridBackground';
import { ContentProtectionShield } from '@/components/security/ContentProtectionShield';
import { SecureAppGate } from '@/components/security/SecureAppGate';
import { AppPageTransition } from '@/components/AppPageTransition';
import { AnalyticsScripts } from '@/components/analytics/AnalyticsScripts';
import { AppUpdateBanner } from '@/components/AppUpdateBanner';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { ReferralCapture } from '@/components/ReferralCapture';

export const metadata: Metadata = {
  metadataBase: new URL('https://conceptcleared.site'),
  title: {
    default: 'ConceptCleared — MHT-CET LMS (PCM & PCB)',
    template: '%s | ConceptCleared',
  },
  description:
    'MHT-CET structured batches, protected chapter PDFs, formula books, and CET-pattern CBT mock test series.',
  applicationName: 'ConceptCleared',
  openGraph: {
    type: 'website',
    siteName: 'ConceptCleared',
    url: 'https://conceptcleared.site',
    title: 'ConceptCleared — MHT-CET Batches, Study PDFs & CBT Mocks',
    description:
      'Structured PCM & PCB batches, protected chapter notes, and timed MHT-CET CBT mock tests with instant access.',
    images: [
      {
        url: '/icon-512.png',
        width: 512,
        height: 512,
        alt: 'ConceptCleared — MHT-CET Preparation',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ConceptCleared — MHT-CET Batches, Study PDFs & CBT Mocks',
    description:
      'Structured PCM & PCB batches, protected chapter notes, and timed MHT-CET CBT mock tests.',
    images: ['/icon-512.png'],
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
    shortcut: ['/favicon.ico'],
  },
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
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
    { media: '(prefers-color-scheme: dark)', color: '#030712' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen overflow-x-clip font-sans text-slate-900 antialiased dark:text-slate-100">
        <AnalyticsScripts />
        <AuroraGridBackground />
        <AuthProvider>
          <ContentProtectionShield />
          <SecureAppGate />
          <ReferralCapture />
          <AppUpdateBanner />
          <Navbar />
          <main className="mx-auto w-full max-w-7xl overflow-x-clip px-3.5 pb-24 pt-3.5 sm:px-6 sm:pt-7 md:pb-12">
            <AppPageTransition>{children}</AppPageTransition>
          </main>
          <PwaInstallPrompt />
          <MobileBottomNav />
        </AuthProvider>
      </body>
    </html>
  );
}
