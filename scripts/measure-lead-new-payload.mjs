/**
 * Measure /leads/new data-fetch weight (catalog + customers + employees).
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

const plant = await prisma.plant.findFirst({ select: { id: true, code: true } });
if (!plant) {
  console.log("no plant");
  process.exit(1);
}
const plantIds = [plant.id];
console.log("plant", plant.code);

let t = performance.now();
const products = await prisma.product.findMany({
  where: { plantId: { in: plantIds }, isActive: true },
  select: {
    id: true,
    name: true,
    sku: true,
    categoryId: true,
    variants: {
      where: { isActive: true },
      select: {
        id: true,
        sku: true,
        displayName: true,
        grade: true,
        finish: true,
        thicknessMm: true,
        widthMm: true,
        lengthMm: true,
        diameterMm: true,
        attributes: true,
        unit: { select: { symbol: true } },
        materialMaster: {
          select: {
            id: true,
            specs: true,
            uom: true,
            salesUom: true,
            grade: true,
            thickness: true,
            width: true,
            length: true,
            diameter: true,
            weightPerPiece: true,
            sellingPrice: true,
          },
        },
      },
    },
  },
});
const catalogMs = Math.round(performance.now() - t);
const variantCount = products.reduce((n, p) => n + p.variants.length, 0);
const catalogBytes = Buffer.byteLength(JSON.stringify(products), "utf8");

t = performance.now();
const employeesHeavy = await prisma.employee.findMany({
  where: { plantId: { in: plantIds } },
  include: {
    shift: true,
    department: true,
    designationRecord: true,
    supervisor: { select: { id: true, name: true, code: true } },
    _count: { select: { reports: true } },
    user: { include: { userRoles: { include: { role: true } }, plantAccess: true } },
  },
});
const empHeavyMs = Math.round(performance.now() - t);
const empHeavyBytes = Buffer.byteLength(JSON.stringify(employeesHeavy), "utf8");

t = performance.now();
const employeesLean = await prisma.employee.findMany({
  where: { plantId: { in: plantIds } },
  select: { id: true, name: true },
  orderBy: { name: "asc" },
});
const empLeanMs = Math.round(performance.now() - t);
const empLeanBytes = Buffer.byteLength(JSON.stringify(employeesLean), "utf8");

t = performance.now();
const customers = await prisma.customer.findMany({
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
});
const custMs = Math.round(performance.now() - t);
const custBytes = Buffer.byteLength(JSON.stringify(customers), "utf8");

console.log({
  products: products.length,
  variants: variantCount,
  catalogMs,
  catalogKB: Math.round(catalogBytes / 1024),
  empHeavyMs,
  empHeavyKB: Math.round(empHeavyBytes / 1024),
  empLeanMs,
  empLeanKB: Math.round(empLeanBytes / 1024),
  custMs,
  custKB: Math.round(custBytes / 1024),
  totalApproxKB: Math.round((catalogBytes + empHeavyBytes + custBytes) / 1024),
});

await prisma.$disconnect();
