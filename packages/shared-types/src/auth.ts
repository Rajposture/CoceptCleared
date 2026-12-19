export type UserRole = 'ADMIN' | 'STUDENT';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  status: AccountStatus;
  emailVerified: boolean;
  mfaEnabled: boolean;
  targetExam: string | null;
  targetYear: number | null;
  batchId: string | null;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegisteredDevice {
  id: string;
  userId: string;
  deviceLabel: string;
  userAgentSummary: string;
  ipHash: string;
  isActive: boolean;
  registeredAt: string;
  lastSeenAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorRole: UserRole | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface SecurityEvent {
  id: string;
  userId: string | null;
  eventType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  resolved: boolean;
  createdAt: string;
}
