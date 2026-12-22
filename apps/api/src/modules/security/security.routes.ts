import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const securityRouter = Router();

const captureAlertSchema = z.object({
  trigger: z.enum([
    'PRINT_SCREEN',
    'PRINT_ATTEMPT',
    'SAVE_ATTEMPT',
    'DEVTOOLS_ATTEMPT',
    'SCREEN_CAPTURE_API',
    'CONTEXT_COPY_ATTEMPT',
  ]),
  route: z.string().trim().max(160).default('/'),
});

securityRouter.get('/devices', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('devices')
      .select('id, device_label, user_agent_summary, is_active, registered_at, last_seen_at, revoked_at, revoked_reason')
      .eq('user_id', req.user!.id)
      .order('registered_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

securityRouter.post('/capture-alert', requireAuth, validateBody(captureAlertSchema), async (req, res, next) => {
  try {
    const { trigger, route } = req.body as z.infer<typeof captureAlertSchema>;
    // Ignore admin testing triggers so admin console logs stay clean
    if (req.user!.role === 'ADMIN') {
      return sendSuccess(res, { logged: false });
    }

    const severity = trigger === 'PRINT_SCREEN' || trigger === 'SCREEN_CAPTURE_API' ? 'HIGH' : 'MEDIUM';
    await supabaseAdmin.from('security_events').insert({
      user_id: req.user!.id,
      event_type: 'CONTENT_CAPTURE_ATTEMPT',
      severity,
      description: `Blocked ${trigger} attempt on ${route}`,
      ip_address: req.ip || null,
      metadata: {
        trigger,
        route,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      },
    });

    return sendSuccess(res, { logged: true }, 'Security event recorded', 201);
  } catch (err) {
    return next(err);
  }
});
