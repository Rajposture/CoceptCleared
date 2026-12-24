import { NextResponse } from 'next/server';

const SHA256_FINGERPRINT_REGEX = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;

/**
 * Serves Android App Links verification file at `/.well-known/assetlinks.json`.
 * Set `NEXT_PUBLIC_ANDROID_SHA256_CERT_FINGERPRINTS` in Vercel (comma-separated SHA-256
 * fingerprints from Google Play App Signing / release keystore) to activate verified deep links.
 */
export async function GET() {
  const raw = (process.env.NEXT_PUBLIC_ANDROID_SHA256_CERT_FINGERPRINTS || '').trim();
  const fingerprints = raw
    .split(',')
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => SHA256_FINGERPRINT_REGEX.test(fp));

  const payload =
    fingerprints.length > 0
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: 'com.conceptcleared.lms',
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ]
      : [];

  return NextResponse.json(payload, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, must-revalidate',
    },
  });
}
