import { AppError } from "@/lib/errors";

/** In-process login lockout: 5 failed attempts → 30 minute cooldown per login id. */

const MAX_FAILURES = 5;
const LOCKOUT_MS = 30 * 60 * 1000;

type LockState = {
  failures: number;
  lockedUntil: number | null;
};

const locks = new Map<string, LockState>();

export function normalizeLoginKey(loginId: string) {
  return loginId.trim().toLowerCase();
}

export function getLoginLockRemainingMs(loginId: string): number {
  const key = normalizeLoginKey(loginId);
  const state = locks.get(key);
  if (!state?.lockedUntil) return 0;
  const remaining = state.lockedUntil - Date.now();
  if (remaining <= 0) {
    locks.delete(key);
    return 0;
  }
  return remaining;
}

function lockoutMessage(remainingMs: number) {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `Too many failed sign-in attempts. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export function assertLoginNotLocked(loginId: string) {
  const remaining = getLoginLockRemainingMs(loginId);
  if (remaining <= 0) return;
  throw new AppError(429, "RATE_LIMIT", lockoutMessage(remaining));
}

/** Record a failed attempt. Throws RATE_LIMIT when the account becomes locked. */
export function recordLoginFailure(loginId: string) {
  const key = normalizeLoginKey(loginId);
  const existing = locks.get(key);
  if (existing?.lockedUntil && existing.lockedUntil > Date.now()) {
    throw new AppError(429, "RATE_LIMIT", lockoutMessage(existing.lockedUntil - Date.now()));
  }

  const failures = (existing?.failures ?? 0) + 1;
  if (failures >= MAX_FAILURES) {
    locks.set(key, { failures, lockedUntil: Date.now() + LOCKOUT_MS });
    throw new AppError(429, "RATE_LIMIT", lockoutMessage(LOCKOUT_MS));
  }

  locks.set(key, { failures, lockedUntil: null });
}

export function clearLoginFailures(loginId: string) {
  locks.delete(normalizeLoginKey(loginId));
}

export const LOGIN_LOCKOUT = {
  maxFailures: MAX_FAILURES,
  lockoutMs: LOCKOUT_MS,
} as const;
