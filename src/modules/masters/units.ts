import { z } from "zod";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession, primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { prisma } from "@/db";
import { dedupeUnitsBySymbol, listDistinctUnits } from "@/modules/masters/product-catalog";

export const unitMasterCreateSchema = z.object({
  symbol: z
    .string()
    .trim()
    .min(1, "Symbol is required")
    .max(16)
    .regex(/^[A-Za-z0-9]+$/, "Symbol must be letters/numbers only"),
  name: z.string().trim().min(1, "Name is required").max(80),
  unitType: z.enum(["weight", "count", "length", "volume", "other"]).default("other"),
});

export const unitMasterUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  unitType: z.enum(["weight", "count", "length", "volume", "other"]).optional(),
  isActive: z.boolean().optional(),
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .regex(/^[A-Za-z0-9]+$/, "Symbol must be letters/numbers only")
    .optional(),
});

export type UnitMasterItem = {
  id: string;
  symbol: string;
  name: string;
  unitType: string;
  isActive: boolean;
};

function normalizeSymbol(value: string) {
  return value.trim().toUpperCase();
}

export async function listUnitMasters(options?: { q?: string; activeOnly?: boolean }) {
  const rows = await listDistinctUnits();
  const q = options?.q?.trim().toLowerCase();
  return rows
    .filter((row) => {
      if (options?.activeOnly && !row.isActive) return false;
      if (!q) return true;
      return [row.symbol, row.name, row.unitType].some((v) => v.toLowerCase().includes(q));
    })
    .map(
      (row): UnitMasterItem => ({
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        unitType: row.unitType,
        isActive: row.isActive,
      }),
    );
}

/** Create the same UOM on every accessible plant (shared catalog). */
export async function createUnitMaster(
  session: SessionUser,
  input: z.infer<typeof unitMasterCreateSchema>,
) {
  const symbol = normalizeSymbol(input.symbol);
  const name = input.name.trim();
  const unitType = input.unitType;
  const plantIds = await plantIdsForSession(session);
  if (!plantIds.length) throw new AppError(400, "VALIDATION", "No plant access.");

  const existing = await prisma.unitOfMeasure.findMany({
    where: { plantId: { in: plantIds }, symbol },
    select: { id: true, plantId: true, isActive: true },
  });
  if (existing.some((row) => row.isActive)) {
    throw new AppError(409, "CONFLICT", `Unit symbol ${symbol} already exists.`);
  }

  const existingByPlant = new Map(existing.map((row) => [row.plantId, row]));
  const created: UnitMasterItem[] = [];

  for (const plantId of plantIds) {
    const found = existingByPlant.get(plantId);
    if (found) {
      const row = await prisma.unitOfMeasure.update({
        where: { id: found.id },
        data: { name, unitType, isActive: true },
      });
      created.push({
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        unitType: row.unitType,
        isActive: row.isActive,
      });
      continue;
    }
    const row = await prisma.unitOfMeasure.create({
      data: {
        id: uuidv7(),
        plantId,
        symbol,
        name,
        unitType,
        isActive: true,
      },
    });
    created.push({
      id: row.id,
      symbol: row.symbol,
      name: row.name,
      unitType: row.unitType,
      isActive: row.isActive,
    });
  }

  return dedupeUnitsBySymbol(created)[0]!;
}

/** Update a shared UOM by current symbol across all plants (catalog is global). */
export async function updateUnitMaster(
  session: SessionUser,
  currentSymbolRaw: string,
  input: z.infer<typeof unitMasterUpdateSchema>,
) {
  const currentSymbol = normalizeSymbol(currentSymbolRaw);
  const plantIds = await plantIdsForSession(session);
  if (!plantIds.length) throw new AppError(400, "VALIDATION", "No plant access.");

  // List shows units from every plant; look up the same way so edit doesn't 404
  // when the row only exists on another plant. Match case-insensitively in case
  // older rows were stored with mixed casing.
  const rows = await prisma.unitOfMeasure.findMany({
    where: { symbol: { equals: currentSymbol, mode: "insensitive" } },
  });
  if (!rows.length) throw new AppError(404, "NOT_FOUND", "Unit not found.");

  const nextSymbol = input.symbol ? normalizeSymbol(input.symbol) : currentSymbol;
  if (nextSymbol !== currentSymbol) {
    const clash = await prisma.unitOfMeasure.findFirst({
      where: {
        symbol: { equals: nextSymbol, mode: "insensitive" },
        id: { notIn: rows.map((row) => row.id) },
      },
    });
    if (clash) {
      throw new AppError(409, "CONFLICT", `Unit symbol ${nextSymbol} already exists.`);
    }
  }

  const template = rows[0]!;
  const nextName = input.name != null ? input.name.trim() : template.name;
  const nextUnitType = input.unitType ?? template.unitType;
  const nextActive = input.isActive ?? template.isActive;

  const data = {
    ...(input.name != null ? { name: nextName } : {}),
    ...(input.unitType != null ? { unitType: nextUnitType } : {}),
    ...(input.isActive != null ? { isActive: nextActive } : {}),
    ...(nextSymbol !== currentSymbol ? { symbol: nextSymbol } : {}),
  };

  if (Object.keys(data).length) {
    await prisma.unitOfMeasure.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data,
    });
  }

  // Ensure every accessible plant has this shared symbol (create was plant-scoped).
  const existingPlantIds = new Set(rows.map((row) => row.plantId));
  for (const plantId of plantIds) {
    if (existingPlantIds.has(plantId)) continue;
    await prisma.unitOfMeasure.create({
      data: {
        id: uuidv7(),
        plantId,
        symbol: nextSymbol,
        name: nextName,
        unitType: nextUnitType,
        isActive: nextActive,
      },
    });
  }

  // Keep lead/quote snapshots aligned when symbol changes (e.g. T → MT).
  if (nextSymbol !== currentSymbol) {
    await prisma.leadItem.updateMany({
      where: {
        uom: { equals: currentSymbol, mode: "insensitive" },
      },
      data: { uom: nextSymbol },
    });
    await prisma.quotationItem.updateMany({
      where: {
        uom: { equals: currentSymbol, mode: "insensitive" },
      },
      data: { uom: nextSymbol },
    });
  }

  const updated = await prisma.unitOfMeasure.findFirst({
    where: { plantId: primaryPlant(session), symbol: nextSymbol },
  });
  const fallback = await prisma.unitOfMeasure.findFirst({
    where: { symbol: nextSymbol },
  });
  const row = updated ?? fallback ?? rows[0]!;
  return {
    id: row.id,
    symbol: nextSymbol,
    name: nextName,
    unitType: nextUnitType,
    isActive: nextActive,
  } satisfies UnitMasterItem;
}
