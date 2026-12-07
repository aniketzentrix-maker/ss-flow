/**
 * Compare old vs new /leads/new data-path cost (warm Neon).
 */
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { performance } from "perf_hooks";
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
});

await prisma.$queryRaw`SELECT 1`;
const plant = await prisma.plant.findFirst({ select: { id: true } });
const plantIds = [plant.id];

async function time(label, fn) {
  const start = performance.now();
  await fn();
  const ms = Math.round(performance.now() - start);
  console.log(`${label}: ${ms}ms`);
  return ms;
}

const before = await time("BEFORE parallel (heavy employees + catalog + customers)", () =>
  Promise.all([
    prisma.customer.findMany({
      where: { plantId: { in: plantIds } },
      include: {
        portalUser: { select: { email: true, name: true, phone: true } },
        leads: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            contactPerson: true,
            contactDesignation: true,
            companyName: true,
            email: true,
            phone: true,
            address: true,
            gstin: true,
            customerName: true,
          },
        },
      },
    }),
    prisma.employee.findMany({
      where: { plantId: { in: plantIds } },
      include: {
        shift: true,
        department: true,
        designationRecord: true,
        supervisor: { select: { id: true, name: true, code: true } },
        _count: { select: { reports: true } },
        user: { include: { userRoles: { include: { role: true } }, plantAccess: true } },
      },
    }),
    prisma.product.findMany({
      where: { plantId: { in: plantIds }, isActive: true },
      include: {
        category: true,
        variants: {
          where: { isActive: true },
          include: { unit: true, materialMaster: true },
        },
      },
    }),
    prisma.unitOfMeasure.findMany({ where: { plantId: { in: plantIds }, isActive: true } }),
  ]),
);

const after = await time("AFTER parallel (lean employees + catalog + customers)", () =>
  Promise.all([
    prisma.customer.findMany({
      where: { plantId: { in: plantIds } },
      include: {
        portalUser: { select: { email: true, name: true, phone: true } },
        leads: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            contactPerson: true,
            contactDesignation: true,
            companyName: true,
            email: true,
            phone: true,
            address: true,
            gstin: true,
            customerName: true,
          },
        },
      },
    }),
    prisma.employee.findMany({
      where: { plantId: { in: plantIds }, active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { plantId: { in: plantIds }, isActive: true },
      include: {
        category: true,
        variants: {
          where: { isActive: true },
          include: { unit: true, materialMaster: true },
        },
      },
    }),
    prisma.unitOfMeasure.findMany({ where: { plantId: { in: plantIds }, isActive: true } }),
  ]),
);

console.log(`delta: ${before - after}ms faster server data path`);
await prisma.$disconnect();
