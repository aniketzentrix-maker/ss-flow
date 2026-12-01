import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { hasPermission } from "@/lib/rbac/authz";

export function allow(session: SessionUser, code: string) {
  if (!hasPermission(session, code)) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
}

/** Pass if the session has any of the listed permissions. */
export function allowAny(session: SessionUser, ...codes: string[]) {
  if (!codes.length || !codes.some((code) => hasPermission(session, code))) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
}
