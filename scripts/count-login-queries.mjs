import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";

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

const prisma = new PrismaClient({
  datasources: { db: { url: normalizeDatabaseUrl(env("DATABASE_URL")) } },
  log: [{ emit: "event", level: "query" }],
});

let n = 0;
let queries = [];
prisma.$on("query", (e) => {
  n += 1;
  queries.push({ n, duration: e.duration, q: e.query.replace(/\s+/g, " ").slice(0, 140) });
});

async function run(label, fn) {
  n = 0;
  queries = [];
  const start = Date.now();
  await fn();
  console.log(`\n${label}: ${Date.now() - start}ms, queries=${n}`);
  for (const row of queries) console.log(`  Q${row.n} ${row.duration}ms ${row.q}`);
}

await prisma.$queryRaw`SELECT 1`;

await run("DEEP include (current)", () =>
  prisma.user.findUnique({
    where: { email: "admin@ssflow.local" },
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
  }),
);

await run("AUTH-only", () =>
  prisma.user.findUnique({
    where: { email: "admin@ssflow.local" },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      disabledAt: true,
      deletedAt: true,
      employee: { select: { id: true } },
      userRoles: { select: { role: { select: { code: true } } } },
      userPermissions: { select: { permission: { select: { code: true } } } },
    },
  }),
);

await run("PERM lean after auth", () =>
  prisma.user.findUnique({
    where: { email: "admin@ssflow.local" },
    select: {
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
    },
  }),
);

await run("role permission codes via roleIds raw-ish", async () => {
  const links = await prisma.userRole.findMany({
    where: { user: { email: "admin@ssflow.local" } },
    select: { roleId: true, role: { select: { code: true } } },
  });
  const roleIds = links.map((l) => l.roleId);
  await prisma.rolePermission.findMany({
    where: { roleId: { in: roleIds } },
    select: { permission: { select: { code: true } } },
  });
});

await prisma.$disconnect();
