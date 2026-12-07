/**
 * Login path micro-benchmark (no secrets logged).
 * Usage: node scripts/measure-login-perf.mjs [email]
 */
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { performance } from "perf_hooks";
import { PrismaClient } from "@prisma/client";
import { verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "crypto";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envText = readFileSync(resolve(root, ".env"), "utf8");
function env(key) {
  const m = envText.match(new RegExp(`^${key}=(.+)$`, "m"));
  if (!m) return undefined;
  return m[1].trim().replace(/^["']|["']$/g, "");
}

function normalizeDatabaseUrl(url) {
  if (!url) return url;
  let next = url.replace(/([?&])channel_binding=require(&|$)/g, (_, sep, amp) =>
    amp === "&" ? sep : "",
  );
  next = next.replace(/\?&/, "?").replace(/[?&]$/, "");
  return next;
}

const DATABASE_URL = normalizeDatabaseUrl(env("DATABASE_URL"));
const DIRECT_URL = normalizeDatabaseUrl(env("DIRECT_URL"));
const loginId = (process.argv[2] || "admin@ssflow.local").trim().toLowerCase();
const probePassword = process.argv[3] || "ChangeMe123!";

function hostOf(url) {
  if (!url) return "missing";
  const m = url.match(/@([^/?]+)/);
  const host = m?.[1] || "?";
  return `${host} pooler=${/pooler/.test(host)} pgbouncer=${/pgbouncer=true/.test(url)}`;
}

function hashSecret(value) {
  return createHash("sha256").update(value).digest("hex");
}

function ms(start) {
  return Math.round(performance.now() - start);
}

const argonOpts = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

async function timeStep(label, fn) {
  const start = performance.now();
  const result = await fn();
  console.log(`  ${label}: ${ms(start)}ms`);
  return result;
}

async function runAgainst(label, url) {
  console.log(`\n=== ${label} (${hostOf(url)}) ===`);
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await timeStep("1.connect+SELECT 1 (cold)", () => prisma.$queryRaw`SELECT 1`);
    await timeStep("2.SELECT 1 (warm)", () => prisma.$queryRaw`SELECT 1`);

    const deepInclude = {
      employee: true,
      plantAccess: true,
      userPermissions: { include: { permission: true } },
      userRoles: {
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
        },
      },
    };

    const leanSelect = {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      disabledAt: true,
      deletedAt: true,
      employee: { select: { id: true } },
      plantAccess: {
        select: { plantId: true, plant: { select: { code: true } } },
      },
      userRoles: {
        select: {
          role: {
            select: {
              code: true,
              permissions: { select: { permission: { select: { code: true } } } },
            },
          },
        },
      },
      userPermissions: { select: { permission: { select: { code: true } } } },
    };

    const authOnlySelect = {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      disabledAt: true,
      deletedAt: true,
      employee: { select: { id: true } },
      userRoles: { select: { role: { select: { code: true } } } },
    };

    const deep = await timeStep("3.user.findUnique DEEP include (current login)", () =>
      prisma.user.findUnique({ where: { email: loginId }, include: deepInclude }),
    );
    await timeStep("4.user.findUnique LEAN select (session-style)", () =>
      prisma.user.findUnique({ where: { email: loginId }, select: leanSelect }),
    );
    await timeStep("5.user.findUnique AUTH-only select", () =>
      prisma.user.findUnique({ where: { email: loginId }, select: authOnlySelect }),
    );

    if (!deep) {
      console.log(`  user not found for ${loginId} — skipping verify/session`);
      return;
    }

    const rolePermCount = deep.userRoles.reduce(
      (n, link) => n + (link.role.permissions?.length || 0),
      0,
    );
    console.log(
      `  payload: roles=${deep.userRoles.length} rolePerms=${rolePermCount} userPerms=${deep.userPermissions.length} plants=${deep.plantAccess.length}`,
    );

    await timeStep("6.argon2.verify (OWASP params)", () =>
      verify(deep.passwordHash, probePassword, argonOpts),
    );
    // Wrong password path timing (should be similar)
    await timeStep("7.argon2.verify wrong password", () =>
      verify(deep.passwordHash, "definitely-wrong-password-xxx", argonOpts).catch(() => false),
    );

    const token = randomBytes(32).toString("base64url");
    const sessionId = crypto.randomUUID();
    await timeStep("8.session.create", () =>
      prisma.session.create({
        data: {
          id: sessionId,
          userId: deep.id,
          tokenHash: hashSecret(token),
          expiresAt: new Date(Date.now() + 1000 * 60),
          lastSeenAt: new Date(),
        },
      }),
    );
    await prisma.session.delete({ where: { id: sessionId } }).catch(() => undefined);
  } finally {
    await prisma.$disconnect();
  }
}

console.log("Login perf probe");
console.log(`loginId=${loginId} (password not logged)`);
await runAgainst("DATABASE_URL", DATABASE_URL);
if (DIRECT_URL && DIRECT_URL !== DATABASE_URL) {
  await runAgainst("DIRECT_URL", DIRECT_URL);
}
console.log("\nDone.");
