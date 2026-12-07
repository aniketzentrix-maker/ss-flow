import { prisma } from "@/db";
import { homeFor } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError, readJson } from "@/lib/api";
import {
  findLoginAccountByEmail,
  findLoginAccountByEmployeeCode,
} from "@/lib/auth/login-account";
import { verifyPassword } from "@/lib/auth/password";
import { cookieName } from "@/lib/auth/session";
import { withDbRetry } from "@/lib/db/retry";
import { permissionsForSession } from "@/lib/rbac/authz";
import { AppError } from "@/lib/errors";
import { hashSecret, newSecret, uuidv7 } from "@/lib/ids";
import { loginSchema } from "@/lib/schemas";

const attempts = new Map<string, { count: number; at: number }>();

function logLoginPerf(parts: Record<string, number>) {
  if (process.env.NODE_ENV !== "development" && process.env.LOGIN_PERF !== "1") return;
  const summary = Object.entries(parts)
    .map(([key, value]) => `${key}=${Math.round(value)}ms`)
    .join(" ");
  console.info(`[perf] login ${summary}`);
}

export async function POST(request: Request) {
  const totalStart = performance.now();
  const timing: Record<string, number> = {};
  try {
    assertSameOrigin(request);
    const ip = request.headers.get("x-forwarded-for") ?? "local";
    const current = attempts.get(ip);
    if (current && Date.now() - current.at < 60_000 && current.count > 8) {
      throw new AppError(429, "RATE_LIMIT", "Too many sign-in attempts.");
    }
    const body = await readJson(request, loginSchema);
    const loginId = body.email.trim();

    let mark = performance.now();
    let account = await findLoginAccountByEmail(loginId.toLowerCase());
    timing.userLookupEmail = performance.now() - mark;

    if (!account) {
      mark = performance.now();
      account = await findLoginAccountByEmployeeCode(loginId);
      timing.userLookupCode = performance.now() - mark;
    }

    mark = performance.now();
    const passwordOk = account
      ? await verifyPassword(account.passwordHash, body.password)
      : false;
    timing.passwordVerify = performance.now() - mark;

    if (!account || account.disabledAt || !passwordOk) {
      attempts.set(ip, { count: (current?.count ?? 0) + 1, at: Date.now() });
      timing.total = performance.now() - totalStart;
      logLoginPerf(timing);
      throw new AppError(
        401,
        "INVALID_LOGIN",
        "Employee ID or password is incorrect.",
      );
    }
    attempts.delete(ip);

    const roles = new Set(account.roles);
    // Customer portal is temporarily disabled — staff (employee-linked) accounts still work.
    if (roles.has("customer") && !account.employeeId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Customer portal login is temporarily disabled.",
      );
    }

    const token = newSecret();
    mark = performance.now();
    await withDbRetry(() =>
      prisma.session.create({
        data: {
          id: uuidv7(),
          userId: account.id,
          tokenHash: hashSecret(token),
          expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 12),
          lastSeenAt: new Date(),
        },
      }),
    );
    timing.sessionCreate = performance.now() - mark;

    mark = performance.now();
    const fromDb = account.userPermissionCodes.length
      ? account.userPermissionCodes
      : account.rolePermissionCodes;
    const permissions = permissionsForSession(roles, fromDb);
    const redirect = homeFor({
      userId: account.id,
      email: account.email,
      name: account.name,
      employeeId: account.employeeId,
      plantIds: account.plantIds,
      permissions,
      roles,
    });
    timing.permissionAssemble = performance.now() - mark;
    timing.total = performance.now() - totalStart;
    logLoginPerf(timing);

    const response = jsonData({ redirect });
    response.cookies.set(cookieName(), token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
    return response;
  } catch (error) {
    timing.total = timing.total ?? performance.now() - totalStart;
    logLoginPerf(timing);
    return jsonError(error);
  }
}
