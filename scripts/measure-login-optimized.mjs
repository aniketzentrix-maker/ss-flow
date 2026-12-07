/**
 * Simulates optimized login path timings (lookup + argon2 + session.create).
 * Does not print secrets. Usage: node scripts/measure-login-optimized.mjs [email] [password]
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

const email = (process.argv[2] || "admin@ssflow.local").trim().toLowerCase();
const password = process.argv[3] || env("ADMIN_PASSWORD") || "ChangeMe123!";
const argonOpts = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

const prisma = new PrismaClient({
  datasources: { db: { url: normalizeDatabaseUrl(env("DATABASE_URL")) } },
});

function hashSecret(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function findByEmail(loginEmail) {
  const rows = await prisma.$queryRaw`
    SELECT
      u.id,
      u.password_hash AS "passwordHash",
      u.disabled_at AS "disabledAt",
      e.id AS "employeeId",
      COALESCE((SELECT json_agg(r.code) FROM ss_flow.user_roles ur JOIN ss_flow.roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '[]'::json) AS roles,
      COALESCE((SELECT json_agg(p.code) FROM ss_flow.user_permissions up JOIN ss_flow.permissions p ON p.id = up.permission_id WHERE up.user_id = u.id), '[]'::json) AS "userPermissionCodes",
      COALESCE((SELECT json_agg(DISTINCT p.code) FROM ss_flow.user_roles ur JOIN ss_flow.role_permissions rp ON rp.role_id = ur.role_id JOIN ss_flow.permissions p ON p.id = rp.permission_id WHERE ur.user_id = u.id), '[]'::json) AS "rolePermissionCodes",
      COALESCE((SELECT json_agg(upa.plant_id) FROM ss_flow.user_plant_access upa WHERE upa.user_id = u.id), '[]'::json) AS "plantIds"
    FROM ss_flow.users u
    LEFT JOIN ss_flow.employees e ON e.user_id = u.id
    WHERE u.email = ${loginEmail}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

console.log("Optimized login path probe (password not logged)");
const total = performance.now();

let t = performance.now();
await prisma.$queryRaw`SELECT 1`;
console.log(`warmup SELECT 1: ${Math.round(performance.now() - t)}ms`);

t = performance.now();
const account = await findByEmail(email);
const lookupMs = performance.now() - t;
console.log(`userLookup (1 SQL): ${Math.round(lookupMs)}ms found=${Boolean(account)}`);

if (!account) {
  await prisma.$disconnect();
  process.exit(1);
}

t = performance.now();
const ok = await verify(account.passwordHash, password, argonOpts);
const verifyMs = performance.now() - t;
console.log(`passwordVerify: ${Math.round(verifyMs)}ms ok=${ok}`);

t = performance.now();
const sessionId = crypto.randomUUID();
const token = randomBytes(32).toString("base64url");
await prisma.session.create({
  data: {
    id: sessionId,
    userId: account.id,
    tokenHash: hashSecret(token),
    expiresAt: new Date(Date.now() + 60_000),
    lastSeenAt: new Date(),
  },
});
const sessionMs = performance.now() - t;
console.log(`sessionCreate: ${Math.round(sessionMs)}ms`);
await prisma.session.delete({ where: { id: sessionId } }).catch(() => undefined);

const totalMs = performance.now() - total;
console.log(
  `TOTAL (warm path excl. cold connect): ${Math.round(lookupMs + verifyMs + sessionMs)}ms`,
);
console.log(`script wall (incl warmup): ${Math.round(totalMs)}ms`);
await prisma.$disconnect();
