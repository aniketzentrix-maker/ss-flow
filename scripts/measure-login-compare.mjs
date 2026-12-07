/**
 * Before/after style comparison for login lookup strategies (warm connection).
 */
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { performance } from "perf_hooks";
import { createHash, randomBytes } from "crypto";
import { PrismaClient } from "@prisma/client";
import { verify } from "@node-rs/argon2";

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
  return next.replace(/\?&/, "?").replace(/[?&]$/, "");
}

const email = "admin@ssflow.local";
const password = env("ADMIN_PASSWORD") || "x";
const argonOpts = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const prisma = new PrismaClient({
  datasources: { db: { url: normalizeDatabaseUrl(env("DATABASE_URL")) } },
});

function hashSecret(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function deepLookup() {
  return prisma.user.findUnique({
    where: { email },
    include: {
      employee: true,
      plantAccess: true,
      userPermissions: { include: { permission: true } },
      userRoles: {
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
        },
      },
    },
  });
}

async function optimizedLookup() {
  const rows = await prisma.$queryRaw`
    SELECT
      u.id,
      u.password_hash AS "passwordHash",
      COALESCE((SELECT json_agg(r.code) FROM ss_flow.user_roles ur JOIN ss_flow.roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '[]'::json) AS roles,
      COALESCE((SELECT json_agg(DISTINCT p.code) FROM ss_flow.user_roles ur JOIN ss_flow.role_permissions rp ON rp.role_id = ur.role_id JOIN ss_flow.permissions p ON p.id = rp.permission_id WHERE ur.user_id = u.id), '[]'::json) AS "rolePermissionCodes"
    FROM ss_flow.users u
    WHERE u.email = ${email}
    LIMIT 1
  `;
  return rows[0];
}

await prisma.$queryRaw`SELECT 1`;

async function time(label, fn) {
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    await fn();
    samples.push(Math.round(performance.now() - start));
  }
  const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  console.log(`${label}: ${samples.join(", ")} ms (avg ${avg})`);
  return avg;
}

const beforeLookup = await time("BEFORE deep include lookup", deepLookup);
const afterLookup = await time("AFTER 1-SQL lookup", optimizedLookup);

const account = await optimizedLookup();
const startV = performance.now();
await verify(account.passwordHash, password, argonOpts).catch(() => false);
const verifyMs = Math.round(performance.now() - startV);

const sessionId = crypto.randomUUID();
const startS = performance.now();
await prisma.session.create({
  data: {
    id: sessionId,
    userId: account.id,
    tokenHash: hashSecret(randomBytes(32).toString("base64url")),
    expiresAt: new Date(Date.now() + 60_000),
    lastSeenAt: new Date(),
  },
});
const sessionMs = Math.round(performance.now() - startS);
await prisma.session.delete({ where: { id: sessionId } }).catch(() => undefined);

console.log(`passwordVerify: ${verifyMs}ms`);
console.log(`sessionCreate: ${sessionMs}ms`);
console.log(`BEFORE estimated login: ${beforeLookup + verifyMs + sessionMs}ms`);
console.log(`AFTER estimated login: ${afterLookup + verifyMs + sessionMs}ms`);

await prisma.$disconnect();
