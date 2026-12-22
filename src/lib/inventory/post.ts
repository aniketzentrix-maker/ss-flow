import { moveMeasures } from "./measures";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/db";
import { applyMovement, type MovementType } from "../domain/buckets";
import { fromMilli, toMilli } from "../domain/qty";
import { AppError, stockError } from "../errors";
import { uuidv7 } from "../ids";
import { ADMIN_ROLE_CODE } from "@/lib/rbac/authz";
import { normalizeUom } from "@/lib/domain/uom";
import { setLocalPgSchema } from "@/lib/db/pg-schema";

type Tx = Prisma.TransactionClient;

/** Interactive transactions on serverless Postgres (Neon) need explicit limits. */
export const COMMAND_TX_OPTS = { maxWait: 15_000, timeout: 30_000 } as const;
export const QUICK_TX_OPTS = { maxWait: 8_000, timeout: 15_000 } as const;

function qtyText(value: { toString(): string }) {
  return value.toString();
}

export async function runCommand<T extends Prisma.InputJsonObject>(options: {
  userId: string;
  route: string;
  serializeRetries?: boolean;
  key: string | null;
  run: (tx: Tx) => Promise<T>;
  /** Override interactive-transaction wait/timeout (Neon round-trips add up for chatty commands). */
  txOpts?: { maxWait?: number; timeout?: number };
}): Promise<T> {
  if (!options.key) {
    throw new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header.");
  }
  try {
    return await prisma.$transaction(async (tx) => {
      // Serialize identical retries before reading business state.
      if (options.serializeRetries) {
        const token = JSON.stringify([options.userId, options.route, options.key]);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${token},0))`;
      }
      const existing = await tx.idempotencyKey.findUnique({
        where: {
          userId_route_key: {
            userId: options.userId,
            route: options.route,
            key: options.key!,
          },
        },
      });
      if (existing) return existing.response as T;
      const result = await options.run(tx);
      await tx.idempotencyKey.create({
        data: {
          id: uuidv7(),
          userId: options.userId,
          route: options.route,
          key: options.key!,
          response: result,
        },
      });
      return result;
    }, options.txOpts ?? COMMAND_TX_OPTS);
  } catch (error) {
    if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002") {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { userId_route_key: { userId: options.userId, route: options.route, key: options.key } },
      });
      if (existing) return existing.response as T;
    }
    throw error;
  }
}

async function lockBalance(tx: Tx, plantId: string, batchId: string, locationId: string, uom: string) {
  await setLocalPgSchema(tx);
  await tx.stockBalance.upsert({
    where: { batchId_locationId: { batchId, locationId } },
    create: {
      id: uuidv7(),
      plantId,
      batchId,
      locationId,
      uom,
    },
    update: {},
  });
  await tx.$queryRaw`
    SELECT id FROM stock_balances
    WHERE batch_id = ${batchId}::uuid AND location_id = ${locationId}::uuid
    FOR UPDATE
  `;
  const row = await tx.stockBalance.findUnique({
    where: { batchId_locationId: { batchId, locationId } },
    select: {
      id: true,
      measures: true,
      uom: true,
      availableQty: true,
      reservedQty: true,
      qcHoldQty: true,
      wipQty: true,
      finishedQty: true,
      scrapQty: true,
      rejectedQty: true,
      inTransitQty: true,
    },
  });
  if (!row) throw new AppError(500, "STOCK_MISSING", "Stock balance could not be locked.");
  return row;
}

export async function postMovement(
  tx: Tx,
  input: {
    plantId: string;
    batchId: string;
    locationId: string;
    destLocationId?: string | null;
    weightKg?: string;
    movementValue?: string;
    type: MovementType;
    qty: string;
    uom?: string;
    reason?: string;
    referenceType?: string;
    referenceId?: string;
    referenceLineId?: string;
    performedBy: string;
  },
) {
  const qty = toMilli(input.qty);
  const existingBalance = await tx.stockBalance.findUnique({
    where: { batchId_locationId: { batchId: input.batchId, locationId: input.locationId } },
    select: { uom: true },
  });
  const batch = await tx.materialBatch.findUnique({
    where: { id: input.batchId },
    select: { material: { select: { uom: true } } },
  });
  const uom = normalizeUom(existingBalance?.uom ?? input.uom ?? batch?.material.uom ?? "KG");
  if (input.uom && normalizeUom(input.uom) !== uom) {
    throw new AppError(409, "UOM_MISMATCH", `Stock for this batch is recorded in ${uom}.`);
  }
  const row = await lockBalance(tx, input.plantId, input.batchId, input.locationId, uom);
  if (normalizeUom(row.uom) !== uom) {
    throw new AppError(409, "UOM_MISMATCH", `Stock for this batch is recorded in ${row.uom}.`);
  }
  if (uom === "PCS" && qty % 1000n !== 0n) throw new AppError(400, "QTY_INVALID", "Enter whole pieces.");
  if (input.type === "adjust" && qty > 0n && (row.measures as Record<string, unknown>).available)
    throw new AppError(409, "LOT_BALANCE", "Receive additional valued material on a new batch.");
  const before = {
    available: toMilli(qtyText(row.availableQty)),
    reserved: toMilli(qtyText(row.reservedQty)),
    qcHold: toMilli(qtyText(row.qcHoldQty)),
    wip: toMilli(qtyText(row.wipQty)),
    finished: toMilli(qtyText(row.finishedQty)),
    scrap: toMilli(qtyText(row.scrapQty)),
    rejected: toMilli(qtyText(row.rejectedQty)),
    inTransit: toMilli(qtyText(row.inTransitQty ?? "0")),
  };
  let next;
  try {
    next = applyMovement(before, input.type, qty);
  } catch (error) {
    stockError(error);
  }
  const { measures, weightKg, movementValue } = moveMeasures(
    row.measures,
    before,
    next,
    qty < 0n ? -qty : qty,
    input.weightKg ?? (uom === "KG" ? fromMilli(qty < 0n ? -qty : qty) : undefined),
    input.movementValue,
  );
  await tx.stockBalance.update({
    where: { id: row.id },
    data: {
      measures,
      availableQty: fromMilli(next.available),
      reservedQty: fromMilli(next.reserved),
      qcHoldQty: fromMilli(next.qcHold),
      wipQty: fromMilli(next.wip),
      finishedQty: fromMilli(next.finished),
      scrapQty: fromMilli(next.scrap),
      rejectedQty: fromMilli(next.rejected),
      inTransitQty: fromMilli(next.inTransit),
    },
  });
  const ledger = await tx.stockLedger.create({
    data: {
      id: uuidv7(),
      plantId: input.plantId,
      batchId: input.batchId,
      locationId: input.locationId,
      destLocationId: input.destLocationId ?? null,
      weightKg,
      movementValue,
      movementType: input.type,
      qty: fromMilli(qty < 0n ? -qty : qty),
      uom,
      reason: input.reason,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      referenceLineId: input.referenceLineId ?? null,
      performedBy: input.performedBy,
    },
  });
  return { ledgerId: ledger.id, weightKg, movementValue };
}

export async function nextNumber(tx: Tx, plantId: string, prefix: string) {
  const year = new Date().getFullYear();
  const row = await tx.numberSequence.upsert({
    where: { plantId_prefix_year: { plantId, prefix, year } },
    create: { plantId, prefix, year, value: 1 },
    update: { value: { increment: 1 } },
  });
  const value = row.value;
  return `${prefix}-${year}-${String(value).padStart(5, "0")}`;
}

export async function addDaily(tx: Tx, plantId: string, receipts: string, output: string, scrap: string) {
  const now = new Date();
  const day = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  await tx.plantDailyStat.upsert({
    where: { plantId_day: { plantId, day } },
    create: { plantId, day, receiptsKg: receipts, outputKg: output, scrapKg: scrap },
    update: {
      receiptsKg: { increment: receipts },
      outputKg: { increment: output },
      scrapKg: { increment: scrap },
    },
  });
}

export async function audit(
  tx: Tx,
  input: {
    userId: string;
    action: string;
    resource: string;
    resourceId?: string;
    reason?: string;
    payload?: Prisma.InputJsonObject;
  },
) {
  await tx.auditEvent.create({
    data: {
      id: uuidv7(),
      userId: input.userId,
      action: input.action,
      resource: input.resource,
      resourceId: input.resourceId,
      reason: input.reason,
      payload: input.payload ?? {},
    },
  });
}

export async function notifyUsers(
  tx: Tx,
  input: {
    userIds: string[];
    type: string;
    title: string;
    body: string;
    href?: string;
    payload?: Prisma.InputJsonObject;
  },
) {
  const unique = [...new Set(input.userIds)];
  if (unique.length) {
    await tx.notification.createMany({
      data: unique.map((userId) => ({
        id: uuidv7(),
        userId,
        title: input.title,
        body: input.body,
        href: input.href,
      })),
    });
  }
  await tx.outbox.create({
    data: {
      id: uuidv7(),
      type: input.type,
      payload: { ...(input.payload ?? {}), title: input.title, userIds: unique },
      deliveredAt: new Date(),
    },
  });
}

export async function usersWithPermission(tx: Tx, plantId: string, permission: string) {
  const rows = await tx.user.findMany({
    where: {
      disabledAt: null,
      plantAccess: { some: { plantId } },
      userRoles: { some: { role: { permissions: { some: { permission: { code: permission } } } } } },
    },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** Desk users who should be alerted for a new website lead (includes plant admins). */
export async function usersForPlantLeadAlerts(tx: Tx, plantId: string) {
  const [plantScoped, admins] = await Promise.all([
    tx.user.findMany({
      where: {
        disabledAt: null,
        plantAccess: { some: { plantId } },
        userRoles: {
          some: {
            role: {
              permissions: {
                some: { permission: { code: { in: ["lead.manage", "lead.view"] } } },
              },
            },
          },
        },
      },
      select: { id: true },
    }),
    tx.user.findMany({
      where: {
        disabledAt: null,
        userRoles: { some: { role: { code: ADMIN_ROLE_CODE } } },
      },
      select: { id: true },
    }),
  ]);
  return [...new Set([...plantScoped.map((r) => r.id), ...admins.map((r) => r.id)])];
}
