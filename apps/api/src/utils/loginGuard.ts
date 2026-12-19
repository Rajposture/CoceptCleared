import { sha256Hex } from './crypto';

interface LockoutEntry {
  failures: number;
  lockedUntilMs: number;
  lastAttemptMs: number;
}

const MAX_CONSECUTIVE_FAILURES = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const FAILURE_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
const MAX_TRACKED_KEYS = 5000;

const attemptStore = new Map<string, LockoutEntry>();

function makeKey(email: string): string {
  return sha256Hex(email.trim().toLowerCase());
}

export function checkLoginLockout(email: string): { locked: boolean; retryAfterSeconds: number } {
  const key = makeKey(email);
  const entry = attemptStore.get(key);
  if (!entry) return { locked: false, retryAfterSeconds: 0 };

  const now = Date.now();
  if (entry.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((entry.lockedUntilMs - now) / 1000),
    };
  }

  // Expired window: clean up stale entry
  if (now - entry.lastAttemptMs > FAILURE_WINDOW_MS) {
    attemptStore.delete(key);
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordFailedLoginAttempt(email: string): {
  failures: number;
  newlyLocked: boolean;
  retryAfterSeconds: number;
} {
  const key = makeKey(email);
  const now = Date.now();
  const prev = attemptStore.get(key);

  if (attemptStore.size >= MAX_TRACKED_KEYS) {
    const oldestKey = attemptStore.keys().next().value;
    if (oldestKey) attemptStore.delete(oldestKey);
  }

  const failures = prev && now - prev.lastAttemptMs <= FAILURE_WINDOW_MS ? prev.failures + 1 : 1;
  const newlyLocked = failures >= MAX_CONSECUTIVE_FAILURES;
  const lockedUntilMs = newlyLocked ? now + LOCKOUT_DURATION_MS : 0;

  attemptStore.set(key, {
    failures,
    lockedUntilMs,
    lastAttemptMs: now,
  });

  return {
    failures,
    newlyLocked,
    retryAfterSeconds: newlyLocked ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

export function clearLoginAttempts(email: string): void {
  attemptStore.delete(makeKey(email));
}

export function resetAllLoginAttemptsForTests(): void {
  attemptStore.clear();
}
