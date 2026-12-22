import { Errors } from './errors';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function assertValidUuid(value: unknown, label = 'ID'): string {
  if (!isValidUuid(value)) {
    throw Errors.badRequest(`Invalid ${label} format`);
  }
  return value.trim();
}

/**
 * Strips PostgREST filter syntax characters (, () ' " \ % _ * ;) and caps length
 * so user search queries can NEVER break out of `.or()` or `.ilike()` filters.
 */
export function sanitizeSearchQuery(input: unknown, maxLen = 80): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[,()'"\\%_*;<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/** Escapes HTML special characters for safe interpolation inside transactional email templates */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FAKE_UTR_PREFIXES = [
  'TEST',
  'FAKE',
  'DEMO',
  'DUMMY',
  'FREE',
  'BYPASS',
  'HACK',
  'SAMPLE',
  'ABCD',
  'QWERTY',
  'ADMIN',
  'NONE',
  'NULL',
];

const SEQUENTIAL_DIGITS = '01234567890123456789';
const REVERSE_DIGITS = '98765432109876543210';

/**
 * Validates Indian UPI UTR / RRN format and blocks trivial fake/dummy references:
 * - Accepts standard 12-digit NPCI UPI RRN (e.g., 435512345678)
 * - Accepts 12-30 char bank/PSP UPI transaction IDs containing at least 8 digits (e.g., T2412201234567890123, UPI435512345678)
 * - Rejects repeating chars (111111111111), sequential runs (123456789012), low-entropy strings, and dummy keywords
 */
export function validateUpiUtr(raw: string): { valid: boolean; normalized: string; reason?: string } {
  const normalized = raw.trim().toUpperCase().replace(/[\s\-_/]+/g, '');

  if (!/^[A-Z0-9]{12,30}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Enter a valid 12-digit UPI UTR / Reference number from your payment receipt (e.g., 435512345678).',
    };
  }

  // Must have at least 8 numeric digits (real UPI RRNs are 12 digits; PSP IDs embed date/RRN digits)
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length < 8) {
    return {
      valid: false,
      normalized,
      reason: 'Invalid UTR format. Copy the exact 12-digit UTR / Ref No. shown in PhonePe, GPay, or Paytm.',
    };
  }

  // Reject pure 12-digit numbers starting with 0 (NPCI RRNs start with Julian year digit 1-9)
  if (/^0{3,}/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Invalid UTR number. Please enter the real UPI reference number from your payment app.',
    };
  }

  // Reject repeating single character or low-entropy patterns (< 4 distinct characters)
  const uniqueChars = new Set(normalized.split(''));
  if (uniqueChars.size < 4) {
    return {
      valid: false,
      normalized,
      reason: 'This does not look like a valid UPI UTR number. Please copy the exact UTR from your UPI receipt.',
    };
  }

  // Reject obvious sequential digit runs (123456789012 / 987654321098)
  if (
    digitsOnly.length >= 8 &&
    (SEQUENTIAL_DIGITS.includes(digitsOnly.slice(0, 8)) || REVERSE_DIGITS.includes(digitsOnly.slice(0, 8)))
  ) {
    return {
      valid: false,
      normalized,
      reason: 'Sequential test numbers are not valid UPI UTR references. Please enter your real payment UTR.',
    };
  }

  // Reject obvious fake/test words
  if (FAKE_UTR_PREFIXES.some((word) => normalized.includes(word))) {
    return {
      valid: false,
      normalized,
      reason: 'Invalid UTR reference. Please enter your genuine UPI transaction reference number.',
    };
  }

  return { valid: true, normalized };
}
