import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { logger } from '../middleware/requestLogger';
import { escapeHtml } from '../utils/sanitize';
import { formatIstTimestamp, sendTransactionalEmail } from './email.service';

const ALERT_COOLDOWN_MS = 15 * 60 * 1000; // Max 1 email per 15 min per error fingerprint
const recentFingerprints = new Map<string, number>();

function pruneCooldowns(now: number) {
  if (recentFingerprints.size < 100) return;
  for (const [k, ts] of recentFingerprints.entries()) {
    if (now - ts > ALERT_COOLDOWN_MS) recentFingerprints.delete(k);
  }
}

export interface ErrorAlertInput {
  source: 'SERVER_500' | 'CLIENT_RUNTIME';
  message: string;
  path?: string;
  digest?: string;
  userAgent?: string;
  userId?: string;
}

export async function reportProductionError(input: ErrorAlertInput): Promise<void> {
  const safeMessage = input.message.replace(/[\r\n]+/g, ' ').trim().slice(0, 400);
  const safePath = (input.path || '/').trim().slice(0, 200);
  const fingerprint = `${input.source}:${safePath}:${safeMessage.slice(0, 80)}`;
  const now = Date.now();
  pruneCooldowns(now);

  // Deduplicate BEFORE writing to Supabase audit_logs so repeated errors NEVER bloat the database
  const lastRecorded = recentFingerprints.get(fingerprint) ?? 0;
  if (now - lastRecorded < ALERT_COOLDOWN_MS) return;
  recentFingerprints.set(fingerprint, now);

  // Persist to audit_logs (best-effort, auto-pruned after 14 days by storage hygiene sweep)
  try {
    await supabaseAdmin.from('audit_logs').insert({
      actor_user_id: input.userId ?? null,
      action: input.source === 'SERVER_500' ? 'SERVER_500_ERROR' : 'CLIENT_RUNTIME_ERROR',
      entity_type: 'TELEMETRY',
      metadata: {
        message: safeMessage,
        path: safePath,
        digest: input.digest?.slice(0, 64) ?? null,
        userAgent: input.userAgent?.slice(0, 200) ?? null,
      },
    });
  } catch {
    // Never cascade errors inside error telemetry
  }

  // Optional throttled email alert when ERROR_ALERT_EMAIL (or production EMAIL_REPLY_TO) is configured
  const alertRecipient = env.ERROR_ALERT_EMAIL || (env.NODE_ENV === 'production' ? env.EMAIL_REPLY_TO : undefined);
  if (!alertRecipient) return;

  try {
    const istTime = formatIstTimestamp();
    await sendTransactionalEmail({
      to: alertRecipient,
      templateName: 'production_error_alert',
      subject: `[ConceptCleared Alert] ${input.source === 'SERVER_500' ? 'API 500' : 'App Error'} on ${safePath}`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; padding: 16px;">
          <h2 style="margin: 0 0 10px 0; color: #b91c1c;">Production Error Detected</h2>
          <p style="margin: 0 0 12px 0; font-size: 13px; color: #475569;">Time: ${escapeHtml(istTime)} • Source: <strong>${escapeHtml(input.source)}</strong></p>
          <table cellpadding="6" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; width: 100%; font-size: 13px;">
            <tr><td style="color:#64748b;width:110px;">Route</td><td><strong>${escapeHtml(safePath)}</strong></td></tr>
            <tr><td style="color:#64748b;">Message</td><td style="font-family:monospace;">${escapeHtml(safeMessage)}</td></tr>
            ${input.digest ? `<tr><td style="color:#64748b;">Digest</td><td style="font-family:monospace;">${escapeHtml(input.digest)}</td></tr>` : ''}
            ${input.userAgent ? `<tr><td style="color:#64748b;">Device</td><td>${escapeHtml(input.userAgent.slice(0, 180))}</td></tr>` : ''}
          </table>
          <p style="margin: 12px 0 0 0; font-size: 11px; color: #94a3b8;">Similar alerts for this exact error are muted for 15 minutes.</p>
        </div>
      `,
      text: `ConceptCleared Error Alert (${input.source})\nTime: ${istTime}\nRoute: ${safePath}\nMessage: ${safeMessage}`,
    });
  } catch (err) {
    logger.warn({ err }, 'Failed to dispatch throttled error alert email');
  }
}

export function __resetErrorAlertCooldownForTests(): void {
  recentFingerprints.clear();
}
