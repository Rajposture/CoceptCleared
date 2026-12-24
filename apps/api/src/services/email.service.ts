import { resend } from '../config/resend';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { logger } from '../middleware/requestLogger';
import { escapeHtml } from '../utils/sanitize';

export interface SendEmailOptions {
  userId?: string;
  to: string;
  templateName: string;
  subject: string;
  html: string;
  text?: string;
}

const BRAND_BLUE = '#0284c7';
const BRAND_BLUE_DARK = '#0369a1';
const INK = '#0f172a';
const BODY = '#334155';
const MUTED = '#64748b';
const BORDER = '#e2e8f0';
const CANVAS = '#f4f6fa';
const SURFACE_ALT = '#f8fafc';

export function getEmailFrontendBaseUrl(): string {
  const raw = env.FRONTEND_URL.split(',')[0]?.trim().replace(/\/+$/, '') || '';
  if (raw && !raw.includes('localhost') && !raw.includes('127.0.0.1')) {
    return raw;
  }
  return env.NODE_ENV === 'production' ? 'https://conceptcleared.site' : raw || 'http://localhost:3000';
}

const VERIFIED_DEFAULT_EMAIL_FROM = 'ConceptCleared <no-reply@mail.conceptcleared.site>';

export function resolveEmailFrom(): string {
  const configured = (env.EMAIL_FROM || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!configured || /@example\.com\b/i.test(configured)) {
    return VERIFIED_DEFAULT_EMAIL_FROM;
  }
  return configured;
}

function getEmailLogoUrl(): string {
  if (env.EMAIL_LOGO_URL) return env.EMAIL_LOGO_URL;
  const base = getEmailFrontendBaseUrl();
  if (/localhost|127\.0\.0\.1/i.test(base)) {
    return 'https://conceptcleared.site/icon-192.png';
  }
  return `${base}/icon-192.png`;
}

function getDisplayHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'conceptcleared.site';
  }
}

export function formatIstTimestamp(date: Date = new Date()): string {
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(date) + ' IST'
    );
  } catch {
    return `${date.toISOString()} UTC`;
  }
}

export function describeDeviceFromUserAgent(userAgent?: string | null): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Unknown device';

  if (ua.includes('ConceptClearedSecure') || ua.includes('com.conceptcleared.lms')) {
    return 'ConceptCleared Android App';
  }

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = '';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

function formatExamStream(targetExam?: string | null, targetYear?: number | null): string {
  const year = targetYear || 2027;
  if (targetExam === 'MHT_CET_PCB') return `MHT-CET ${year} • PCB`;
  if (targetExam === 'MHT_CET_PCMB') return `MHT-CET ${year} • PCMB`;
  return `MHT-CET ${year} • PCM`;
}

function firstNameOf(fullName?: string | null): string {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return 'Student';
  return trimmed.split(/\s+/)[0] || 'Student';
}

function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface DetailRow {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}

function renderDetailTable(rows: DetailRow[]): string {
  const items = rows
    .map((row, idx) => {
      const borderTop = idx === 0 ? '' : `border-top: 1px solid ${BORDER};`;
      const fontFamily = row.mono
        ? "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace"
        : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
      const color = row.highlight ? '#047857' : INK;
      return `
        <tr>
          <td style="padding: 11px 16px; ${borderTop} font-size: 13px; color: ${MUTED}; vertical-align: top; width: 42%;">${escapeHtml(row.label)}</td>
          <td align="right" style="padding: 11px 16px; ${borderTop} font-size: 13px; font-weight: 600; color: ${color}; font-family: ${fontFamily}; vertical-align: top; word-break: break-word;">${escapeHtml(row.value)}</td>
        </tr>`;
    })
    .join('');

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: separate; border-spacing: 0; background-color: ${SURFACE_ALT}; border: 1px solid ${BORDER}; border-radius: 10px; overflow: hidden; margin: 20px 0;">
      ${items}
    </table>`;
}

function renderPrimaryButton(label: string, href: string): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 24px 0 8px 0;">
      <tr>
        <td align="center" bgcolor="${BRAND_BLUE}" style="border-radius: 8px; background-color: ${BRAND_BLUE};">
          <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px; letter-spacing: -0.01em;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>`;
}

function renderEmailLayout(params: {
  preheader: string;
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  heading: string;
  bodyHtml: string;
  footerNote?: string;
}): string {
  const logoUrl = escapeHtml(getEmailLogoUrl());
  const baseUrl = getEmailFrontendBaseUrl();
  const displayHost = getDisplayHost(baseUrl);
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(params.heading)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: ${CANVAS}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${BODY}; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent; mso-hide: all;">
    ${escapeHtml(params.preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: ${CANVAS}; padding: 28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 560px; background-color: #ffffff; border: 1px solid ${BORDER}; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);">
          <!-- Top Brand Accent -->
          <tr>
            <td style="height: 4px; background-color: ${BRAND_BLUE}; font-size: 0; line-height: 0;">&nbsp;</td>
          </tr>

          <!-- Header -->
          <tr>
            <td style="padding: 22px 28px 18px 28px; border-bottom: 1px solid ${BORDER};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="padding-right: 12px;">
                    <a href="${escapeHtml(baseUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration: none; display: inline-block;">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td valign="middle" style="padding-right: 10px;">
                            <img src="${logoUrl}" alt="ConceptCleared" width="36" height="36" style="display: block; width: 36px; height: 36px; border-radius: 8px; border: 1px solid ${BORDER};" />
                          </td>
                          <td valign="middle">
                            <div style="font-size: 16px; font-weight: 700; color: ${INK}; letter-spacing: -0.02em; line-height: 1.2;">ConceptCleared</div>
                            <div style="font-size: 11px; font-weight: 500; color: ${MUTED}; line-height: 1.3;">MHT-CET Preparation</div>
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: ${params.badgeBg}; color: ${params.badgeColor}; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap;">
                      ${escapeHtml(params.badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 28px 28px 24px 28px;">
              <h1 style="margin: 0 0 12px 0; font-size: 21px; font-weight: 700; color: ${INK}; letter-spacing: -0.02em; line-height: 1.3;">
                ${escapeHtml(params.heading)}
              </h1>
              ${params.bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 18px 28px 22px 28px; background-color: ${SURFACE_ALT}; border-top: 1px solid ${BORDER};">
              ${
                params.footerNote
                  ? `<p style="margin: 0 0 10px 0; font-size: 12px; color: ${MUTED}; line-height: 1.55;">${escapeHtml(params.footerNote)}</p>`
                  : ''
              }
              <p style="margin: 0 0 8px 0; font-size: 12px; color: ${MUTED};">
                <a href="${escapeHtml(baseUrl)}" style="color: ${BRAND_BLUE_DARK}; text-decoration: none; font-weight: 500;">${escapeHtml(displayHost)}</a>
                &nbsp;&bull;&nbsp;
                <a href="${escapeHtml(baseUrl)}/store" style="color: ${BRAND_BLUE_DARK}; text-decoration: none; font-weight: 500;">Store</a>
                &nbsp;&bull;&nbsp;
                <a href="${escapeHtml(baseUrl)}/dashboard" style="color: ${BRAND_BLUE_DARK}; text-decoration: none; font-weight: 500;">Dashboard</a>
                &nbsp;&bull;&nbsp;
                <a href="${escapeHtml(baseUrl)}/privacy" style="color: ${BRAND_BLUE_DARK}; text-decoration: none; font-weight: 500;">Privacy</a>
                &nbsp;&bull;&nbsp;
                <a href="mailto:support@conceptcleared.site" style="color: ${BRAND_BLUE_DARK}; text-decoration: none; font-weight: 500;">support@conceptcleared.site</a>
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.5;">
                This is an automated message from ConceptCleared. Please do not share passwords or unlock codes with anyone.<br />
                &copy; ${year} ConceptCleared. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendTransactionalEmail(opts: SendEmailOptions): Promise<void> {
  let providerMessageId: string | null = null;
  let status: 'SENT' | 'FAILED' = 'SENT';
  let errorMessage: string | null = null;
  const senderAddress = resolveEmailFrom();

  try {
    if (env.RESEND_API_KEY && env.RESEND_API_KEY !== 're_placeholder_key') {
      const response = await resend.emails.send({
        from: senderAddress,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        ...(opts.text ? { text: opts.text } : {}),
        ...(env.EMAIL_REPLY_TO ? { replyTo: env.EMAIL_REPLY_TO } : {}),
      });
      providerMessageId = response.data?.id ?? null;
      if (response.error) {
        status = 'FAILED';
        errorMessage = response.error.message;
        logger.warn({ err: response.error, from: senderAddress, to: opts.to, templateName: opts.templateName }, 'Resend returned error');
      }
    } else {
      status = 'FAILED';
      errorMessage = 'RESEND_API_KEY is not configured';
      logger.warn({ to: opts.to, templateName: opts.templateName }, 'Resend API key not configured; email skipped');
    }
  } catch (err) {
    status = 'FAILED';
    errorMessage = err instanceof Error ? err.message : 'Unknown Resend error';
    logger.error({ err, from: senderAddress, to: opts.to, templateName: opts.templateName }, 'Failed to send email via Resend');
  }

  try {
    // Note: Never store raw PDF password inside email_logs
    await supabaseAdmin.from('email_logs').insert({
      user_id: opts.userId ?? null,
      recipient_email: opts.to,
      template_name: opts.templateName,
      subject: opts.subject,
      provider_message_id: providerMessageId,
      status,
      error_message: errorMessage,
    });
  } catch {
    // Logging failure must never break transactional flows
  }
}

export async function sendWelcomeSignupEmail(params: {
  userId: string;
  to: string;
  fullName?: string | null;
  targetExam?: string | null;
  targetYear?: number | null;
  authMethod: 'EMAIL' | 'GOOGLE';
  emailVerificationRequired?: boolean;
}): Promise<void> {
  const firstName = firstNameOf(params.fullName);
  const stream = formatExamStream(params.targetExam, params.targetYear);
  const baseUrl = getEmailFrontendBaseUrl();
  const ctaUrl = `${baseUrl}/store`;

  const verifyCallout = params.emailVerificationRequired
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0; background-color: #f0f9ff; border: 1px solid #bae6fd; border-radius: 10px;">
        <tr>
          <td style="padding: 13px 16px; font-size: 13px; color: #0c4a6e; line-height: 1.55;">
            <strong style="color: #0369a1;">Action needed:</strong> Please confirm your email address using the separate verification link sent to your inbox before accessing paid PDFs.
          </td>
        </tr>
      </table>`
    : '';

  const stepsHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0 6px 0; border: 1px solid ${BORDER}; border-radius: 10px; background-color: ${SURFACE_ALT};">
      <tr>
        <td style="padding: 12px 16px; font-size: 13px; color: ${BODY}; line-height: 1.5;">
          <strong style="color: ${INK};">1. Explore MHT-CET Batches</strong><br />
          <span style="color: ${MUTED};">Structured subject folders, lectures &amp; course PDFs in one place.</span>
        </td>
      </tr>
      <tr>
        <td style="padding: 12px 16px; border-top: 1px solid ${BORDER}; font-size: 13px; color: ${BODY}; line-height: 1.5;">
          <strong style="color: ${INK};">2. Practice Timed CBT Mocks</strong><br />
          <span style="color: ${MUTED};">Real CET exam interface with solutions &amp; Mistake Notebook review.</span>
        </td>
      </tr>
      <tr>
        <td style="padding: 12px 16px; border-top: 1px solid ${BORDER}; font-size: 13px; color: ${BODY}; line-height: 1.5;">
          <strong style="color: ${INK};">3. Ask Mentors Directly</strong><br />
          <span style="color: ${MUTED};">Share question doubts or screenshots anytime in Mentor Chat.</span>
        </td>
      </tr>
    </table>`;

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Welcome to <strong>ConceptCleared</strong>. Your student account is ready for <strong>${escapeHtml(stream)}</strong> across both the web platform and the Android app.
    </p>
    ${verifyCallout}
    ${renderDetailTable([
      { label: 'Registered Email', value: params.to },
      { label: 'Target Stream', value: stream },
      { label: 'Sign-In Method', value: params.authMethod === 'GOOGLE' ? 'Google Account' : 'Email & Password' },
    ])}
    ${stepsHtml}
    ${renderPrimaryButton('Explore Store & Batches', ctaUrl)}
    <p style="margin: 14px 0 0 0; font-size: 12px; color: ${MUTED}; line-height: 1.55;">
      Need help getting started? Open <strong>Chats</strong> inside the app to message our team directly.
    </p>
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    `Welcome to ConceptCleared! Your student account is ready for ${stream} on web and Android.`,
    params.emailVerificationRequired
      ? 'Action needed: Please confirm your email address using the verification link sent to your inbox.'
      : '',
    `Registered Email: ${params.to}`,
    `Sign-In Method: ${params.authMethod === 'GOOGLE' ? 'Google Account' : 'Email & Password'}`,
    '',
    `Explore Store & Batches: ${ctaUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'SIGNUP_WELCOME',
    subject: `Welcome to ConceptCleared, ${firstName}`,
    html: renderEmailLayout({
      preheader: `Your ${stream} account on ConceptCleared is ready.`,
      badgeText: 'Welcome',
      badgeBg: '#e0f2fe',
      badgeColor: BRAND_BLUE_DARK,
      heading: `Welcome to ConceptCleared, ${firstName}`,
      bodyHtml,
    }),
    text,
  });
}

export async function sendLoginAlertEmail(params: {
  userId: string;
  to: string;
  fullName?: string | null;
  authMethod: 'EMAIL' | 'GOOGLE';
  userAgent?: string | null;
  ipAddress?: string | null;
}): Promise<void> {
  const firstName = firstNameOf(params.fullName);
  const whenIst = formatIstTimestamp();
  const deviceLabel = describeDeviceFromUserAgent(params.userAgent);
  const ipLabel = (params.ipAddress || '').replace(/^::ffff:/, '').trim() || 'Not available';
  const methodLabel = params.authMethod === 'GOOGLE' ? 'Google Sign-In' : 'Email & Password';
  const baseUrl = getEmailFrontendBaseUrl();
  const securityUrl = `${baseUrl}/dashboard?tab=security`;

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      We detected a new sign-in to your ConceptCleared account. If this was you, no action is needed.
    </p>
    ${renderDetailTable([
      { label: 'Account', value: params.to },
      { label: 'Time', value: whenIst },
      { label: 'Method', value: methodLabel },
      { label: 'Device', value: deviceLabel },
      { label: 'IP Address', value: ipLabel, mono: true },
    ])}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0 4px 0; background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 10px;">
      <tr>
        <td style="padding: 13px 16px; font-size: 13px; color: #78350f; line-height: 1.55;">
          <strong>Wasn&rsquo;t you?</strong> Reset your password immediately and review your active device in Account Security.
        </td>
      </tr>
    </table>
    ${renderPrimaryButton('Review Account Security', securityUrl)}
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    'We detected a new sign-in to your ConceptCleared account.',
    `Account: ${params.to}`,
    `Time: ${whenIst}`,
    `Method: ${methodLabel}`,
    `Device: ${deviceLabel}`,
    `IP Address: ${ipLabel}`,
    '',
    `If this wasn't you, reset your password and review security here: ${securityUrl}`,
  ].join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'LOGIN_ALERT',
    subject: 'New sign-in to your ConceptCleared account',
    html: renderEmailLayout({
      preheader: `New ${methodLabel} from ${deviceLabel} on ${whenIst}.`,
      badgeText: 'Security',
      badgeBg: '#fef3c7',
      badgeColor: '#92400e',
      heading: 'New sign-in detected',
      bodyHtml,
      footerNote: 'You are receiving this security alert whenever a new session starts on your ConceptCleared web or Android account.',
    }),
    text,
  });
}

export async function sendPaymentReceiptEmail(params: {
  userId: string;
  to: string;
  studentName?: string | null;
  orderNumber: string;
  itemTitle: string;
  itemTypeLabel?: string | null;
  amountInr: number;
  paymentReference: string;
  purchaseCode?: string | null;
  actionUrl?: string | null;
}): Promise<void> {
  const firstName = firstNameOf(params.studentName);
  const formattedAmount = formatInr(params.amountInr);
  const paidOn = formatIstTimestamp();
  const baseUrl = getEmailFrontendBaseUrl();
  const ctaUrl = params.actionUrl
    ? params.actionUrl.startsWith('http')
      ? params.actionUrl
      : `${baseUrl}${params.actionUrl.startsWith('/') ? '' : '/'}${params.actionUrl}`
    : `${baseUrl}/dashboard?tab=library`;

  const rows: DetailRow[] = [
    { label: 'Item', value: params.itemTitle },
    ...(params.itemTypeLabel ? [{ label: 'Category', value: params.itemTypeLabel }] : []),
    { label: 'Order ID', value: params.orderNumber, mono: true },
    { label: 'UPI / Bank Ref', value: params.paymentReference, mono: true },
    ...(params.purchaseCode ? [{ label: 'Purchase ID', value: params.purchaseCode, mono: true }] : []),
    { label: 'Paid On', value: paidOn },
    { label: 'Status', value: 'Paid · Access Unlocked', highlight: true },
  ];

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 18px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Thank you for your payment. Your access on ConceptCleared has been activated automatically and is ready on both web and Android.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 4px 0 18px 0; background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px;">
      <tr>
        <td style="padding: 16px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: #047857; text-transform: uppercase; letter-spacing: 0.06em;">Amount Paid</div>
          <div style="margin-top: 4px; font-size: 28px; font-weight: 800; color: #064e3b; letter-spacing: -0.02em; line-height: 1.15;">${escapeHtml(formattedAmount)}</div>
        </td>
        <td align="right" valign="middle" style="padding: 16px 20px;">
          <span style="display: inline-block; padding: 5px 11px; border-radius: 999px; background-color: #059669; color: #ffffff; font-size: 11px; font-weight: 700; letter-spacing: 0.03em; white-space: nowrap;">
            Confirmed
          </span>
        </td>
      </tr>
    </table>

    ${renderDetailTable(rows)}
    ${renderPrimaryButton('Open My Library', ctaUrl)}
    <p style="margin: 14px 0 0 0; font-size: 12px; color: ${MUTED}; line-height: 1.55;">
      Keep this email for your records. If you ever need help accessing your content, reply in <strong>Mentor Support</strong> with Order ID <code>${escapeHtml(params.orderNumber)}</code>.
    </p>
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    'Thank you for your payment. Your ConceptCleared access is now unlocked on web and Android.',
    `Amount Paid: ${formattedAmount}`,
    `Item: ${params.itemTitle}`,
    `Order ID: ${params.orderNumber}`,
    `UPI / Bank Ref: ${params.paymentReference}`,
    params.purchaseCode ? `Purchase ID: ${params.purchaseCode}` : '',
    `Paid On: ${paidOn}`,
    'Status: Paid · Access Unlocked',
    '',
    `Open My Library: ${ctaUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'PAYMENT_APPROVED',
    subject: `Payment Receipt — ${params.orderNumber} (${formattedAmount})`,
    html: renderEmailLayout({
      preheader: `Payment confirmed for ${params.itemTitle} (${formattedAmount}). Access is unlocked.`,
      badgeText: 'Receipt',
      badgeBg: '#d1fae5',
      badgeColor: '#065f46',
      heading: 'Payment confirmed',
      bodyHtml,
    }),
    text,
  });
}

export async function sendPaymentRevokedEmail(params: {
  userId: string;
  to: string;
  studentName?: string | null;
  orderNumber: string;
  reason: string;
}): Promise<void> {
  const firstName = firstNameOf(params.studentName);
  const baseUrl = getEmailFrontendBaseUrl();

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Access associated with the order below has been revoked by our team. If you believe this was a mistake or have already completed payment, please contact us inside Mentor Support.
    </p>
    ${renderDetailTable([
      { label: 'Order ID', value: params.orderNumber, mono: true },
      { label: 'Reason', value: params.reason },
      { label: 'Updated On', value: formatIstTimestamp() },
    ])}
    ${renderPrimaryButton('Contact Mentor Support', `${baseUrl}/chat`)}
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    `Access for order ${params.orderNumber} was revoked.`,
    `Reason: ${params.reason}`,
    '',
    `Contact Mentor Support: ${baseUrl}/chat`,
  ].join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'PAYMENT_REVOKED',
    subject: `Access Update — Order ${params.orderNumber}`,
    html: renderEmailLayout({
      preheader: `Access update regarding order ${params.orderNumber}.`,
      badgeText: 'Order Update',
      badgeBg: '#fee2e2',
      badgeColor: '#991b1b',
      heading: 'Order access revoked',
      bodyHtml,
    }),
    text,
  });
}

export async function sendPaymentRefundEmail(params: {
  userId: string;
  to: string;
  studentName?: string | null;
  purchaseCode?: string | null;
  refundAmountInr: number;
  upiRefundUtr?: string | null;
  reason: string;
  status: 'INITIATED' | 'COMPLETED';
  entitlementRevoked?: boolean;
}): Promise<void> {
  const firstName = firstNameOf(params.studentName);
  const formattedAmount = formatInr(params.refundAmountInr);
  const baseUrl = getEmailFrontendBaseUrl();
  const isCompleted = params.status === 'COMPLETED';

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      ${
        isCompleted
          ? 'Your refund from ConceptCleared has been processed to your UPI account.'
          : 'A refund has been initiated for your ConceptCleared purchase. We will confirm once your bank completes the transfer.'
      }
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 4px 0 18px 0; background-color: #f0f9ff; border: 1px solid #bae6fd; border-radius: 10px;">
      <tr>
        <td style="padding: 16px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: ${BRAND_BLUE_DARK}; text-transform: uppercase; letter-spacing: 0.06em;">Refund Amount</div>
          <div style="margin-top: 4px; font-size: 26px; font-weight: 800; color: ${INK}; letter-spacing: -0.02em; line-height: 1.15;">${escapeHtml(formattedAmount)}</div>
        </td>
        <td align="right" valign="middle" style="padding: 16px 20px;">
          <span style="display: inline-block; padding: 5px 11px; border-radius: 999px; background-color: ${isCompleted ? '#0284c7' : '#d97706'}; color: #ffffff; font-size: 11px; font-weight: 700; white-space: nowrap;">
            ${isCompleted ? 'Completed' : 'Initiated'}
          </span>
        </td>
      </tr>
    </table>
    ${renderDetailTable([
      ...(params.purchaseCode ? [{ label: 'Purchase ID', value: params.purchaseCode, mono: true }] : []),
      ...(params.upiRefundUtr ? [{ label: 'Refund UPI Ref', value: params.upiRefundUtr, mono: true }] : []),
      { label: 'Reason', value: params.reason },
      { label: 'Updated On', value: formatIstTimestamp() },
      ...(params.entitlementRevoked ? [{ label: 'Content Access', value: 'Revoked' }] : []),
    ])}
    ${renderPrimaryButton('Contact Mentor Support', `${baseUrl}/chat`)}
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    isCompleted
      ? `Your ConceptCleared refund of ${formattedAmount} has been completed.`
      : `Your ConceptCleared refund of ${formattedAmount} has been initiated.`,
    params.purchaseCode ? `Purchase ID: ${params.purchaseCode}` : '',
    params.upiRefundUtr ? `Refund UPI Ref: ${params.upiRefundUtr}` : '',
    `Reason: ${params.reason}`,
    '',
    `Mentor Support: ${baseUrl}/chat`,
  ]
    .filter(Boolean)
    .join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'PAYMENT_REFUND',
    subject: `Refund ${isCompleted ? 'Completed' : 'Initiated'} — ${formattedAmount}`,
    html: renderEmailLayout({
      preheader: `Refund ${isCompleted ? 'completed' : 'initiated'} for ${formattedAmount}.`,
      badgeText: 'Refund',
      badgeBg: '#e0f2fe',
      badgeColor: BRAND_BLUE_DARK,
      heading: isCompleted ? 'Refund completed' : 'Refund initiated',
      bodyHtml,
    }),
    text,
  });
}

export async function sendPdfPasswordEmail(params: {
  userId: string;
  to: string;
  studentName: string;
  noteTitle: string;
  purchaseCode: string;
  pdfPassword: string;
}): Promise<void> {
  const firstName = firstNameOf(params.studentName);
  const baseUrl = getEmailFrontendBaseUrl();

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Your protected study PDF <strong>${escapeHtml(params.noteTitle)}</strong> is ready. Use the private unlock password below to open your downloaded copy.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0; background-color: #f0f9ff; border: 1px solid #bae6fd; border-radius: 10px;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: ${BRAND_BLUE_DARK}; text-transform: uppercase; letter-spacing: 0.06em;">Individual PDF Unlock Password</div>
          <div style="margin-top: 8px; font-size: 21px; font-weight: 700; font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; letter-spacing: 0.06em; color: ${INK}; word-break: break-all;">${escapeHtml(params.pdfPassword)}</div>
        </td>
      </tr>
    </table>
    ${renderDetailTable([
      { label: 'Document', value: params.noteTitle },
      { label: 'Purchase ID', value: params.purchaseCode, mono: true },
      { label: 'Issued On', value: formatIstTimestamp() },
    ])}
    ${renderPrimaryButton('Open My Library', `${baseUrl}/dashboard?tab=library`)}
    <p style="margin: 14px 0 0 0; font-size: 12px; color: ${MUTED}; line-height: 1.55;">
      For your protection, this document is uniquely linked to your account. Do not share the file or password publicly.
    </p>
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    `Your protected study PDF "${params.noteTitle}" (Purchase ID: ${params.purchaseCode}) is ready.`,
    `Unlock Password: ${params.pdfPassword}`,
    '',
    'Do not share this file or password publicly.',
    `Open My Library: ${baseUrl}/dashboard?tab=library`,
  ].join('\n');

  // Never attach raw PDFs to email; send only the individualized password for the downloaded copy
  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'PDF_PASSWORD_DELIVERY',
    subject: `Unlock Password — ${params.noteTitle}`,
    html: renderEmailLayout({
      preheader: `Your private unlock password for ${params.noteTitle}.`,
      badgeText: 'Protected PDF',
      badgeBg: '#e0f2fe',
      badgeColor: BRAND_BLUE_DARK,
      heading: 'Your study PDF is ready',
      bodyHtml,
    }),
    text,
  });
}

export async function sendAccountDeletionRequestEmail(params: {
  userId: string;
  to: string;
  studentName?: string | null;
  reason?: string | null;
}): Promise<void> {
  const firstName = firstNameOf(params.studentName);
  const baseUrl = getEmailFrontendBaseUrl();

  const bodyHtml = `
    <p style="margin: 0 0 12px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      Hi ${escapeHtml(firstName)},
    </p>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: ${BODY}; line-height: 1.6;">
      We received your request to delete your ConceptCleared account and associated personal data. Our team will process deletion within <strong>7 business days</strong>.
    </p>
    ${renderDetailTable([
      { label: 'Account', value: params.to },
      { label: 'Requested On', value: formatIstTimestamp() },
      ...(params.reason ? [{ label: 'Note', value: params.reason }] : []),
    ])}
    <p style="margin: 12px 0 0 0; font-size: 13px; color: ${MUTED}; line-height: 1.6;">
      If you did not submit this request or want to cancel it, reply to <strong>support@conceptcleared.site</strong> or message us in Mentor Support right away.
    </p>
    ${renderPrimaryButton('Open Support Chat', `${baseUrl}/chat`)}
  `;

  const text = [
    `Hi ${firstName},`,
    '',
    'We received your ConceptCleared account deletion request and will complete it within 7 business days.',
    `Account: ${params.to}`,
    params.reason ? `Note: ${params.reason}` : '',
    '',
    'To cancel this request, email support@conceptcleared.site immediately.',
  ]
    .filter(Boolean)
    .join('\n');

  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'ACCOUNT_DELETION_REQUEST',
    subject: 'Account Deletion Request Received — ConceptCleared',
    html: renderEmailLayout({
      preheader: 'We received your ConceptCleared account deletion request.',
      badgeText: 'Account',
      badgeBg: '#fee2e2',
      badgeColor: '#991b1b',
      heading: 'Account deletion request received',
      bodyHtml,
    }),
    text,
  });
}
