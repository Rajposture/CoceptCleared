export interface ParsedBankCreditAlert {
  isCredit: boolean;
  amountInr: number | null;
  orderNumber: string | null;
  bankReference: string | null;
  reason?: string;
}

const DEBIT_OR_NON_CREDIT_PATTERNS: RegExp[] = [
  /\b(?:debited|withdrawn|spent|deducted|paid\s+to(?!\s+you\b)|sent\s+to|transferred\s+to|purchase\s+of)\b/i,
  /\b(?:your\s+(?:otp|one\s*time\s*password|verification\s*code)|otp\s+(?:is|for)\b|\d{4,8}\s+is\s+your\s+otp)\b/i,
  /\b(?:collect\s+request|payment\s+request|has\s+requested|requested\s+(?:rs\.?|inr|₹)|approve\s+request)\b/i,
  /\b(?:(?:transaction|payment|transfer|upi)\s+(?:has\s+)?(?:failed|declined|reversed|been\s+rejected|expired)|(?:is|was|status)\s+(?:failed|declined|reversed|unsuccessful|rejected))\b/i,
];

const CREDIT_SIGNAL_PATTERNS: RegExp[] = [
  /\bcredited\b/i,
  /\breceived\b/i,
  /\bdeposited\b/i,
  /\bsent\s+you\b/i,
  /\bpaid\s+you\b/i,
  /\bpaid\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+to\s+you\b/i,
  /\bcredit\s+alert\b/i,
  /\bpayment\s+of\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+received\b/i,
  /\bcr\s+by\b/i,
  /\bincoming\s+upi\b/i,
];

/**
 * Strips standard Indian bank email footers and security disclaimers
 * (e.g. "Never share your OTP / UPI PIN", "To report failed/unauthorized transactions",
 * "If not done by you call 1800...") so genuine HDFC/SBI/ICICI/Axis credit emails are
 * never falsely rejected by boilerplate footer text.
 */
function stripDisclaimersAndFooters(input: string): string {
  const cutMarkers: RegExp[] = [
    /\b(?:never|do\s+not)\s+share\s+(?:your\s+)?(?:otp|pin|mpin|upi\s*pin|cvv|password)/i,
    /\b(?:to\s+report|in\s+case\s+of|for\s+any)\s+(?:any\s+)?(?:unauthorized|unauthorised|fraud|failed|dispute)/i,
    /\bif\s+(?:you\s+have\s+not\s+authorized|not\s+done\s+by\s+you|not\s+u\?)/i,
    /\b(?:please\s+do\s+not\s+reply|this\s+is\s+an?\s+auto[- ]?generated|warm\s+regards|disclaimer\s*:)/i,
  ];

  let trimmed = input;
  for (const marker of cutMarkers) {
    const match = trimmed.match(marker);
    if (match && typeof match.index === 'number' && match.index >= 20) {
      trimmed = trimmed.slice(0, match.index);
    }
  }
  return trimmed.replace(/\s+/g, ' ').trim();
}

/**
 * Strips trailing account-balance clauses so available balance numbers are never mistaken
 * for the credited UPI payment amount.
 */
function stripBalanceClauses(input: string): string {
  return input
    .replace(
      /(?:avl\.?|available|clear|updated|total|closing|current|a\/c)?\s*(?:bal(?:ance)?)\s*(?:is|:|-)?\s*(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d{1,2})?/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAmountString(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000) return null;
  return Number(num.toFixed(2));
}

function extractCreditedAmount(cleanedText: string): number | null {
  const priorityPatterns: RegExp[] = [
    /(?:credited(?:\s+by|\s+with)?|received(?:\s+payment\s+of)?|deposited|sent\s+you|paid\s+you)\s*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|is\s+(?:successfully\s+)?)?(?:credited|received|deposited)/i,
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:credited(?:\s+by|\s+with)?|received|paid\s+you|sent\s+you)\s+([\d,]+(?:\.\d{1,2})?)/i,
  ];

  for (const pattern of priorityPatterns) {
    const match = cleanedText.match(pattern);
    if (match?.[1]) {
      const parsed = parseAmountString(match[1]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function extractOrderNumber(text: string): string | null {
  const match = text.match(/\b(ORD-\d{8}-[A-Z0-9]{6})\b/i);
  return match?.[1] ? match[1].toUpperCase() : null;
}

function extractBankReference(text: string): string | null {
  const anchoredPatterns: RegExp[] = [
    /\b(?:utr|rrn|upi\s*(?:transaction\s*)?ref(?:erence)?(?:\s*(?:no\.?|number))?|ref(?:erence)?(?:\s*(?:no\.?|number))?|txn\s*(?:id|ref)|transaction\s*(?:id|ref))\s*(?:is|[:#/-])?\s*([A-Z0-9]{12,24})\b/i,
    /\bUPI\/(?:CR\/|DR\/|P2[AM]\/)?(\d{12,18})\b/i,
    /\bIMPS\/(?:P2[AM]\/)?(\d{12,18})\b/i,
  ];

  for (const pattern of anchoredPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const cleaned = match[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
      const digitCount = cleaned.replace(/\D/g, '').length;
      if (cleaned.length >= 12 && cleaned.length <= 30 && digitCount >= 8) {
        return cleaned;
      }
    }
  }

  // Fallback: standalone 12-digit NPCI RRN (common in SBI/HDFC/ICICI/Axis/Paytm Business SMS),
  // excluding static account/customer/card/helpline numbers so merchant A/C numbers are never saved as UTR
  const standaloneMatches = text.matchAll(/(?<!\d)(\d{12})(?!\d)/g);
  for (const m of standaloneMatches) {
    const idx = m.index ?? 0;
    const prefix = text.slice(Math.max(0, idx - 28), idx).toLowerCase();
    if (/(?:a\/c|acct|account|card|cust(?:omer)?|call|helpline|toll|1800|mobile|phone)\s*(?:no\.?|number|id|#|:|-)?\s*$/i.test(prefix)) {
      continue;
    }
    return m[1];
  }

  return null;
}

/**
 * Parses Indian bank credit SMS, bank credit emails, and UPI Business notifications
 * (SBI, HDFC, ICICI, Axis, Kotak, BoB, PNB, Canara, Union, Yes, IDFC, GPay Business,
 * PhonePe Business, Paytm Business, BharatPe) with strict credit-only validation.
 */
export function parseIndianBankCreditAlert(rawTitle: string | undefined, rawText: string): ParsedBankCreditAlert {
  const combined = `${rawTitle ? `${rawTitle} ` : ''}${rawText || ''}`.replace(/\s+/g, ' ').trim();
  if (combined.length < 6) {
    return { isCredit: false, amountInr: null, orderNumber: null, bankReference: null, reason: 'Empty alert text' };
  }

  const coreText = stripDisclaimersAndFooters(combined);

  // Check explicit credit signal on the core transaction body
  const hasCreditSignal = CREDIT_SIGNAL_PATTERNS.some((p) => p.test(coreText));
  if (!hasCreditSignal) {
    return {
      isCredit: false,
      amountInr: null,
      orderNumber: null,
      bankReference: null,
      reason: 'Not a bank credit/payment-received notification',
    };
  }

  // Reject debits, OTPs, failed alerts, and UPI collect requests in the core transaction body
  for (const rejectPattern of DEBIT_OR_NON_CREDIT_PATTERNS) {
    if (rejectPattern.test(coreText)) {
      return {
        isCredit: false,
        amountInr: null,
        orderNumber: null,
        bankReference: null,
        reason: 'Rejected non-credit, debit, OTP, or collect-request alert',
      };
    }
  }

  const withoutBalance = stripBalanceClauses(coreText);
  const amountInr = extractCreditedAmount(withoutBalance);
  if (amountInr === null) {
    return {
      isCredit: false,
      amountInr: null,
      orderNumber: null,
      bankReference: null,
      reason: 'Could not extract credited rupee amount',
    };
  }

  const orderNumber = extractOrderNumber(coreText);
  const bankReference = extractBankReference(coreText);

  return {
    isCredit: true,
    amountInr,
    orderNumber,
    bankReference,
  };
}
