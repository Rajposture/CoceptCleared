import { supabaseAdmin } from '../config/supabase';
import { UserRole } from '@jee/shared-types';

export async function recordAuditLog(params: {
  actorId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  await supabaseAdmin.from('audit_logs').insert({
    actor_id: params.actorId ?? null,
    actor_role: params.actorRole ?? null,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    metadata: params.metadata ?? {},
    ip_address: params.ipAddress ?? null,
  });
}

export async function recordSecurityEvent(params: {
  userId?: string | null;
  eventType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await supabaseAdmin.from('security_events').insert({
    user_id: params.userId ?? null,
    event_type: params.eventType,
    severity: params.severity,
    description: params.description,
    ip_address: params.ipAddress ?? null,
    metadata: params.metadata ?? {},
  });
}
