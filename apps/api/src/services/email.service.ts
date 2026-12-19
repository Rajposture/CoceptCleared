import { resend } from '../config/resend';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { logger } from '../middleware/requestLogger';

export interface SendEmailOptions {
  userId?: string;
  to: string;
  templateName: string;
  subject: string;
  html: string;
}

export async function sendTransactionalEmail(opts: SendEmailOptions): Promise<void> {
  let providerMessageId: string | null = null;
  let status: 'SENT' | 'FAILED' = 'SENT';
  let errorMessage: string | null = null;

  try {
    if (env.RESEND_API_KEY && env.RESEND_API_KEY !== 're_placeholder_key') {
      const response = await resend.emails.send({
        from: env.EMAIL_FROM,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
      });
      providerMessageId = response.data?.id ?? null;
      if (response.error) {
        status = 'FAILED';
        errorMessage = response.error.message;
      }
    } else {
      logger.info({ to: opts.to, templateName: opts.templateName }, 'Resend API key not configured; logged email delivery');
    }
  } catch (err) {
    status = 'FAILED';
    errorMessage = err instanceof Error ? err.message : 'Unknown Resend error';
    logger.error({ err, to: opts.to }, 'Failed to send email via Resend');
  }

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
}

export async function sendPdfPasswordEmail(params: {
  userId: string;
  to: string;
  studentName: string;
  noteTitle: string;
  purchaseCode: string;
  pdfPassword: string;
}): Promise<void> {
  // Never attach raw PDFs to email; send only the individualized password for the downloaded copy
  await sendTransactionalEmail({
    userId: params.userId,
    to: params.to,
    templateName: 'PDF_PASSWORD_DELIVERY',
    subject: `Your Document Unlock Password — ${params.noteTitle}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
        <h2 style="color: #0284c7; margin-bottom: 8px;">ConceptCleared Study Material Access</h2>
        <p>Hello ${params.studentName},</p>
        <p>Your watermarked study material <strong>${params.noteTitle}</strong> (Purchase ID: <code>${params.purchaseCode}</code>) is ready in your library.</p>
        <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 10px; padding: 16px; margin: 18px 0;">
          <div style="font-size: 12px; color: #0369a1; text-transform: uppercase; letter-spacing: 0.05em;">Individual PDF Password</div>
          <div style="font-size: 20px; font-weight: 700; font-family: monospace; margin-top: 6px; color: #0f172a;">${params.pdfPassword}</div>
        </div>
        <p style="font-size: 13px; color: #475569;">For your security, this copy is individually watermarked with your account details and purchase ID. Do not share this file or password publicly.</p>
      </div>
    `,
  });
}
