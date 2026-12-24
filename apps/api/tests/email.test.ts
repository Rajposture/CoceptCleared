import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resend } from '../src/config/resend';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/config/supabase';
import {
  describeDeviceFromUserAgent,
  resolveEmailFrom,
  sendAccountDeletionRequestEmail,
  sendLoginAlertEmail,
  sendPaymentReceiptEmail,
  sendPaymentRefundEmail,
  sendPdfPasswordEmail,
  sendWelcomeSignupEmail,
} from '../src/services/email.service';

describe('Branded Transactional Email Service (Resend)', () => {
  const insertedLogs: Array<Record<string, unknown>> = [];
  const sentPayloads: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    insertedLogs.length = 0;
    sentPayloads.length = 0;
    vi.restoreAllMocks();

    env.RESEND_API_KEY = 're_test_live_mock_key_123456';
    env.EMAIL_FROM = 'ConceptCleared <no-reply@mail.conceptcleared.site>';

    vi.spyOn(resend.emails, 'send').mockImplementation(async (payload) => {
      sentPayloads.push(payload as unknown as Record<string, unknown>);
      return { data: { id: 'msg_test_001' }, error: null } as never;
    });

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'email_logs') {
        return {
          insert: async (row: Record<string, unknown>) => {
            insertedLogs.push(row);
            return { data: row, error: null };
          },
        } as never;
      }
      throw new Error(`Unexpected table ${table}`);
    });
  });

  it('formats friendly device labels for Android APK and web browsers', () => {
    expect(
      describeDeviceFromUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 ConceptClearedSecure')
    ).toBe('ConceptCleared Android App');
    expect(
      describeDeviceFromUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36')
    ).toBe('Chrome on Android');
    expect(
      describeDeviceFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36')
    ).toBe('Chrome on Windows');
    expect(
      describeDeviceFromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1')
    ).toBe('Safari on iPhone');
    expect(describeDeviceFromUserAgent('')).toBe('Unknown device');
  });

  it('sends branded welcome email with logo, plain-text fallback, and XSS escaping on signup', async () => {
    await sendWelcomeSignupEmail({
      userId: 'u-1',
      to: 'student@example.com',
      fullName: 'Aarav <script>alert(1)</script>',
      targetExam: 'MHT_CET_PCM',
      targetYear: 2027,
      authMethod: 'EMAIL',
      emailVerificationRequired: true,
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(mail.from).toBe('ConceptCleared <no-reply@mail.conceptcleared.site>');
    expect(mail.to).toBe('student@example.com');
    expect(mail.subject).toBe('Welcome to ConceptCleared, Aarav');
    expect(String(mail.html)).toContain('https://conceptcleared.site/icon-192.png');
    expect(String(mail.html)).toContain('MHT-CET 2027 • PCM');
    expect(String(mail.html)).not.toContain('<script>');
    expect(String(mail.text)).toContain('Welcome to ConceptCleared');
    expect(insertedLogs[0]).toMatchObject({
      template_name: 'SIGNUP_WELCOME',
      provider_message_id: 'msg_test_001',
      status: 'SENT',
    });
  });

  it('sends security login alert email with IST time, device, IP, and security link', async () => {
    await sendLoginAlertEmail({
      userId: 'u-1',
      to: 'student@example.com',
      fullName: 'Priya Sharma',
      authMethod: 'GOOGLE',
      userAgent: 'Mozilla/5.0 ConceptClearedSecure',
      ipAddress: '::ffff:49.36.120.15',
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(mail.subject).toBe('New sign-in to your ConceptCleared account');
    expect(String(mail.html)).toContain('ConceptCleared Android App');
    expect(String(mail.html)).toContain('Google Sign-In');
    expect(String(mail.html)).toContain('49.36.120.15');
    expect(String(mail.html)).toContain('IST');
    expect(String(mail.html)).toContain('/dashboard?tab=security');
    expect(insertedLogs[0]).toMatchObject({ template_name: 'LOGIN_ALERT', status: 'SENT' });
  });

  it('sends formatted payment receipt email with amount, order ID, UPI ref, and escaped title', async () => {
    await sendPaymentReceiptEmail({
      userId: 'u-1',
      to: 'student@example.com',
      studentName: 'Rohan Kulkarni',
      orderNumber: 'ORD-20261224-AB12CD',
      itemTitle: 'Physics Crash Batch <b>Pro</b>',
      itemTypeLabel: 'Course Batch',
      amountInr: 499,
      paymentReference: '535812987654',
      purchaseCode: 'PUR-20261224-001',
      actionUrl: '/courses/course-123',
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(mail.subject).toContain('ORD-20261224-AB12CD');
    expect(mail.subject).toContain('₹499.00');
    expect(String(mail.html)).toContain('₹499.00');
    expect(String(mail.html)).toContain('535812987654');
    expect(String(mail.html)).toContain('PUR-20261224-001');
    expect(String(mail.html)).toContain('&lt;b&gt;Pro&lt;/b&gt;');
    expect(String(mail.html)).not.toContain('<b>Pro</b>');
    expect(String(mail.html)).toContain('/courses/course-123');
    expect(insertedLogs[0]).toMatchObject({ template_name: 'PAYMENT_APPROVED', status: 'SENT' });
  });

  it('escapes PDF password email fields and never logs raw PDF password in email_logs', async () => {
    await sendPdfPasswordEmail({
      userId: 'u-1',
      to: 'student@example.com',
      studentName: 'Sneha <img src=x onerror=alert(1)>',
      noteTitle: 'Rotational Dynamics <i>Notes</i>',
      purchaseCode: 'PUR-999',
      pdfPassword: 'SECRET_UNLOCK_VALUE_123',
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(String(mail.html)).toContain('SECRET_UNLOCK_VALUE_123');
    expect(String(mail.html)).not.toContain('<img src=x');
    expect(String(mail.html)).not.toContain('<i>Notes</i>');
    expect(JSON.stringify(insertedLogs[0])).not.toContain('SECRET_UNLOCK_VALUE_123');
  });

  it('falls back away from placeholder @example.com sender and logs FAILED when API key is missing', async () => {
    env.EMAIL_FROM = 'ConceptCleared <noreply@example.com>';
    expect(resolveEmailFrom()).toBe('ConceptCleared <no-reply@mail.conceptcleared.site>');

    env.RESEND_API_KEY = 're_placeholder_key';
    const sendSpy = vi.spyOn(resend.emails, 'send');
    await sendLoginAlertEmail({
      userId: 'u-1',
      to: 'student@example.com',
      fullName: 'Aman',
      authMethod: 'GOOGLE',
    });
    expect(sendSpy).not.toHaveBeenCalled();
    expect(insertedLogs[0]).toMatchObject({
      template_name: 'LOGIN_ALERT',
      status: 'FAILED',
      error_message: 'RESEND_API_KEY is not configured',
    });
  });

  it('sends branded refund email with formatted INR amount, status pill, and escaped reason', async () => {
    await sendPaymentRefundEmail({
      userId: 'u-1',
      to: 'student@example.com',
      studentName: 'Aman Thakur',
      purchaseCode: 'PUR-2026-009',
      refundAmountInr: 299,
      upiRefundUtr: '535812009988',
      reason: 'Duplicate <b>payment</b>',
      status: 'COMPLETED',
      entitlementRevoked: true,
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(mail.subject).toBe('Refund Completed — ₹299.00');
    expect(String(mail.html)).toContain('PUR-2026-009');
    expect(String(mail.html)).toContain('535812009988');
    expect(String(mail.html)).toContain('&lt;b&gt;payment&lt;/b&gt;');
    expect(String(mail.html)).not.toContain('<b>payment</b>');
    expect(insertedLogs[0]).toMatchObject({ template_name: 'PAYMENT_REFUND', status: 'SENT' });
  });

  it('sends branded account deletion confirmation email with escaped reason', async () => {
    await sendAccountDeletionRequestEmail({
      userId: 'u-1',
      to: 'student@example.com',
      studentName: 'Riya Deshmukh',
      reason: 'Finished MHT-CET <script>x</script>',
    });

    expect(sentPayloads).toHaveLength(1);
    const mail = sentPayloads[0];
    expect(mail.subject).toContain('Account Deletion Request');
    expect(String(mail.html)).toContain('support@conceptcleared.site');
    expect(String(mail.html)).not.toContain('<script>');
    expect(insertedLogs[0]).toMatchObject({ template_name: 'ACCOUNT_DELETION_REQUEST', status: 'SENT' });
  });
});
