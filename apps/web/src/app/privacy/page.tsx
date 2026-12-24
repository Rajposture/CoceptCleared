import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How ConceptCleared collects, uses, protects, and deletes student account, learning, and payment information across Web and Android.',
};

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-slate-200/90 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-2xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:p-8">
      <header className="border-b border-slate-100 pb-4 dark:border-slate-800">
        <p className="text-[11px] font-bold uppercase tracking-wider text-baby-600 dark:text-baby-400">
          ConceptCleared Legal
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Privacy Policy
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Effective Date: December 24, 2026 &bull; Applies to conceptcleared.site and the ConceptCleared Android App (com.conceptcleared.lms)
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Information We Collect</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Account Details:</strong> Full name, email address, optional phone number, profile avatar, and target exam stream (MHT-CET PCM/PCB/PCMB) provided when registering via email or Google Sign-In.
          </li>
          <li>
            <strong>Learning &amp; Assessment Data:</strong> Enrolled courses, lesson completion progress, bookmarks, CBT mock test responses, accuracy analytics, and Mistake Notebook history.
          </li>
          <li>
            <strong>Payment Records:</strong> Order ID, product purchased, INR amount, payment status, and UPI/bank transaction reference needed to unlock content and issue receipts. We never store your UPI PIN, bank login, or card numbers.
          </li>
          <li>
            <strong>Mentor Chat &amp; Uploads:</strong> Messages and optional question screenshots you send inside Mentor Chat. Chat messages and photos automatically expire and are deleted after <strong>7 days</strong>.
          </li>
          <li>
            <strong>Device &amp; Security Data:</strong> A single-device authorization token, basic browser/app user-agent summary, and IP address used to prevent unauthorized account sharing and protect study materials.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">2. How We Use Your Data</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Authenticate your account across web and Android and sync your purchased courses, study PDFs, and test scores.</li>
          <li>Generate individualized, protected study PDFs and enforce authorized single-device access.</li>
          <li>Send transactional emails (welcome notices, login security alerts, payment receipts, refund updates, and PDF unlock codes) via Resend.</li>
          <li>Respond to student doubts in Mentor Chat and prevent fraud or piracy.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">3. Data Sharing &amp; Third-Party Processors</h2>
        <p>
          We do <strong>not</strong> sell or rent student personal data to advertisers or third parties. We use trusted infrastructure providers solely to run the service:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong>Supabase</strong> (encrypted database, authentication, and private file storage)</li>
          <li><strong>Google Firebase Authentication</strong> (optional Google Sign-In)</li>
          <li><strong>Resend</strong> (transactional email delivery)</li>
          <li><strong>Vercel &amp; Render</strong> (application and API hosting)</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">4. Data Retention &amp; Security</h2>
        <p>
          All traffic is encrypted in transit over HTTPS/TLS. Study PDFs are stored in private buckets and served via short-lived signed access. Chat messages and screenshots auto-delete after 7 days; temporary PDF caches auto-purge after 6 hours; operational logs are pruned after 14 days.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">5. Account Deletion &amp; Your Rights</h2>
        <p>
          You can update your profile anytime from your Dashboard, or request permanent deletion of your account and personal data on our{' '}
          <Link href="/delete-account" className="font-semibold text-baby-600 hover:underline dark:text-baby-400">
            Account &amp; Data Deletion page
          </Link>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">6. Contact Us</h2>
        <p>
          For privacy questions or data requests, email{' '}
          <a href="mailto:support@conceptcleared.site" className="font-semibold text-baby-600 hover:underline dark:text-baby-400">
            support@conceptcleared.site
          </a>
          .
        </p>
      </section>

      <footer className="flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-xs font-semibold text-baby-600 dark:border-slate-800 dark:text-baby-400">
        <Link href="/terms" className="hover:underline">Terms &amp; Refund Policy</Link>
        <Link href="/delete-account" className="hover:underline">Delete Account</Link>
        <Link href="/" className="hover:underline">Back to Home</Link>
      </footer>
    </article>
  );
}
