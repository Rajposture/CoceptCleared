import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms of Service & Refund Policy',
  description: 'Terms of use, content licensing, and refund policy for ConceptCleared MHT-CET courses, study PDFs, and CBT mocks.',
};

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-slate-200/90 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-2xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:p-8">
      <header className="border-b border-slate-100 pb-4 dark:border-slate-800">
        <p className="text-[11px] font-bold uppercase tracking-wider text-baby-600 dark:text-baby-400">
          ConceptCleared Legal
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Terms of Service &amp; Refund Policy
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Effective Date: December 24, 2026 &bull; conceptcleared.site &amp; ConceptCleared Android App
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Personal Learning License</h2>
        <p>
          All MHT-CET courses, recorded lectures, study PDFs, formula books, and CBT mock tests on ConceptCleared are licensed solely for your individual exam preparation. Sharing accounts, redistributing PDFs, recording screens, or publishing paid content on Telegram, WhatsApp, or any website is strictly prohibited and may result in immediate account suspension without refund.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">2. Single-Device Security</h2>
        <p>
          To protect course materials, student accounts support one active authorized study device at a time. You may switch devices cleanly by signing in and re-authorizing your primary device from Account Security.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">3. Payments &amp; Access Validity</h2>
        <p>
          Prices are displayed in Indian Rupees (INR). Once payment is confirmed, digital access is unlocked automatically for the validity period shown on the batch or material (typically covering your target MHT-CET exam cycle).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">4. Refund Policy</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Because digital PDFs and course content are unlocked immediately after payment, purchases are generally non-refundable once accessed or downloaded.
          </li>
          <li>
            <strong>Duplicate Payment / Technical Failure:</strong> If you were charged twice for the same order or your bank debited funds without unlocking access, contact us within 7 days with your Order ID and UPI reference number — we will either unlock access immediately or issue a full refund within 5–7 business days.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">5. Support &amp; Contact</h2>
        <p>
          Reach our support team anytime via in-app <strong>Mentor Chat</strong> or email{' '}
          <a href="mailto:support@conceptcleared.site" className="font-semibold text-baby-600 hover:underline dark:text-baby-400">
            support@conceptcleared.site
          </a>
          .
        </p>
      </section>

      <footer className="flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-xs font-semibold text-baby-600 dark:border-slate-800 dark:text-baby-400">
        <Link href="/privacy" className="hover:underline">Privacy Policy</Link>
        <Link href="/delete-account" className="hover:underline">Delete Account</Link>
        <Link href="/" className="hover:underline">Back to Home</Link>
      </footer>
    </article>
  );
}
