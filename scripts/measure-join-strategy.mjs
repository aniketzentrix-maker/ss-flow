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
prisma.$on("query", (e) => {
  n += 1;
  console.log(`  Q${n} ${e.duration}ms ${e.query.replace(/\s+/g, " ").slice(0, 160)}`);
});

async function run(label, fn) {
  n = 0;
  const start = Date.now();
  const result = await fn();
  console.log(`\n${label}: ${Date.now() - start}ms queries=${n}`);
  return result;
}

await run("schema probe", () =>
  prisma.$queryRaw`
    SELECT current_schema() AS schema,
           current_schemas(true) AS schemas,
           (SELECT table_schema FROM information_schema.tables WHERE table_name = 'users' LIMIT 1) AS users_schema
  `,
);

await run("scalar-only user (no relations)", () =>
  prisma.user.findUnique({
    where: { email: "admin@ssflow.local" },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      disabledAt: true,
      deletedAt: true,
    },
  }),
);

await run("raw SQL login bundle (ss_flow)", async () => {
  const rows = await prisma.$queryRaw`
    SELECT
      u.id,
      u.email,
      u.name,
      u.password_hash AS "passwordHash",
      u.disabled_at AS "disabledAt",
      u.deleted_at AS "deletedAt",
      e.id AS "employeeId",
      COALESCE(
        (SELECT json_agg(r.code) FROM ss_flow.user_roles ur
          JOIN ss_flow.roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id),
        '[]'::json
      ) AS roles,
      COALESCE(
        (SELECT json_agg(p.code) FROM ss_flow.user_permissions up
          JOIN ss_flow.permissions p ON p.id = up.permission_id
         WHERE up.user_id = u.id),
        '[]'::json
      ) AS "userPermissionCodes",
      COALESCE(
        (SELECT json_agg(DISTINCT p.code) FROM ss_flow.user_roles ur
          JOIN ss_flow.role_permissions rp ON rp.role_id = ur.role_id
          JOIN ss_flow.permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = u.id),
        '[]'::json
      ) AS "rolePermissionCodes",
      COALESCE(
        (SELECT json_agg(upa.plant_id) FROM ss_flow.user_plant_access upa
         WHERE upa.user_id = u.id),
        '[]'::json
      ) AS "plantIds"
    FROM ss_flow.users u
    LEFT JOIN ss_flow.employees e ON e.user_id = u.id
    WHERE u.email = ${"admin@ssflow.local"}
    LIMIT 1
  `;
  console.log(
    "  row keys:",
    rows[0]
      ? Object.keys(rows[0]).join(",")
      : "none",
  );
  return rows;
});

await run("raw SQL login bundle (unqualified)", async () => {
  const rows = await prisma.$queryRaw`
    SELECT
      u.id,
      u.email,
      u.name,
      u.password_hash AS "passwordHash",
      u.disabled_at AS "disabledAt",
      u.deleted_at AS "deletedAt",
      e.id AS "employeeId",
      COALESCE(
        (SELECT json_agg(r.code) FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = u.id),
        '[]'::json
      ) AS roles,
      COALESCE(
        (SELECT json_agg(p.code) FROM user_permissions up
          JOIN permissions p ON p.id = up.permission_id
         WHERE up.user_id = u.id),
        '[]'::json
      ) AS "userPermissionCodes",
      COALESCE(
        (SELECT json_agg(DISTINCT p.code) FROM user_roles ur
          JOIN role_permissions rp ON rp.role_id = ur.role_id
          JOIN permissions p ON p.id = rp.permission_id
         WHERE ur.user_id = u.id),
        '[]'::json
      ) AS "rolePermissionCodes",
      COALESCE(
        (SELECT json_agg(upa.plant_id) FROM user_plant_access upa
         WHERE upa.user_id = u.id),
        '[]'::json
      ) AS "plantIds"
    FROM users u
    LEFT JOIN employees e ON e.user_id = u.id
    WHERE u.email = ${"admin@ssflow.local"}
    LIMIT 1
  `;
  return rows;
});

await prisma.$disconnect();
