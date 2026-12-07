import { prisma } from "@/db";
import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession, primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, QUICK_TX_OPTS } from "@/lib/inventory/post";
import { allow, allowAny } from "@/modules/shared/allow";

/** Interactive txn limits for grade/finish create (Neon round-trips add up). */
const MASTER_TX_OPTS = QUICK_TX_OPTS;

export function normalizeMasterName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export type GradeMasterItem = {
  id: string;
  name: string;
  normalizedName: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  compatibleProducts: { id: string; name: string; sku: string }[];
};

export type FinishMasterItem = {
  id: string;
  name: string;
  normalizedName: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  compatibleProducts: { id: string; name: string; sku: string }[];
};

/**
 * List all active grades compatible with a specific parent product.
 */
async function productIdsForCompatibilityLookup(productId: string, plantIds?: string[]) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, sku: true },
  });
  if (!product?.sku) return [productId];

  // Lead catalog may pick a different plant/SKU twin than the finishes/grades UI.
  // Include all active twins so associations show in lead create dropdowns.
  const twins = await prisma.product.findMany({
    where: {
      isActive: true,
      OR: [
        { id: productId },
        {
          sku: { equals: product.sku, mode: "insensitive" },
          ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
        },
      ],
    },
    select: { id: true },
  });
  if (!twins.length) return [productId];
  return [...new Set(twins.map((row) => row.id))];
}

export async function listCompatibleGradesForProduct(productId: string, plantIds?: string[]) {
  const productIds = await productIdsForCompatibilityLookup(productId, plantIds);
  const compatibilities = await prisma.productGradeCompatibility.findMany({
    where: {
      productId: { in: productIds },
      isActive: true,
      grade: {
        isActive: true,
        ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
      },
    },
    include: {
      grade: true,
    },
    orderBy: {
      grade: { name: "asc" },
    },
  });

  const seen = new Set<string>();
  const out: {
    id: string;
    name: string;
    normalizedName: string;
    description: string | null;
    isActive: boolean;
  }[] = [];
  for (const c of compatibilities) {
    if (seen.has(c.grade.id)) continue;
    seen.add(c.grade.id);
    out.push({
      id: c.grade.id,
      name: c.grade.name,
      normalizedName: c.grade.normalizedName,
      description: c.grade.description,
      isActive: c.grade.isActive,
    });
  }
  return out;
}

/**
 * List all active finishes compatible with a specific parent product.
 */
export async function listCompatibleFinishesForProduct(productId: string, plantIds?: string[]) {
  const productIds = await productIdsForCompatibilityLookup(productId, plantIds);
  const compatibilities = await prisma.productFinishCompatibility.findMany({
    where: {
      productId: { in: productIds },
      isActive: true,
      finish: {
        isActive: true,
        ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
      },
    },
    include: {
      finish: true,
    },
    orderBy: {
      finish: { name: "asc" },
    },
  });

  const seen = new Set<string>();
  const out: {
    id: string;
    name: string;
    normalizedName: string;
    description: string | null;
    isActive: boolean;
  }[] = [];
  for (const c of compatibilities) {
    if (seen.has(c.finish.id)) continue;
    seen.add(c.finish.id);
    out.push({
      id: c.finish.id,
      name: c.finish.name,
      normalizedName: c.finish.normalizedName,
      description: c.finish.description,
      isActive: c.finish.isActive,
    });
  }
  return out;
}

/**
 * List all grades for management interface.
 */
export async function listAllGrades(options?: {
  plantIds?: string[];
  q?: string;
  activeOnly?: boolean;
}): Promise<GradeMasterItem[]> {
  const { plantIds, q, activeOnly = false } = options ?? {};
  const query = q?.trim().toLowerCase();

  const grades = await prisma.gradeMaster.findMany({
    where: {
      ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
      ...(activeOnly ? { isActive: true } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { normalizedName: { contains: query, mode: "insensitive" } },
              { description: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      normalizedName: true,
      description: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      compatibilities: {
        where: { isActive: true },
        select: {
          product: {
            select: { id: true, name: true, sku: true },
          },
        },
      },
    },
    orderBy: [{ name: "asc" }, { createdAt: "desc" }],
  });

  return grades.map((g) => ({
    id: g.id,
    name: g.name,
    normalizedName: g.normalizedName,
    description: g.description,
    isActive: g.isActive,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
    compatibleProducts: g.compatibilities.map((c) => c.product),
  }));
}

/**
 * List all finishes for management interface.
 */
export async function listAllFinishes(options?: {
  plantIds?: string[];
  q?: string;
  activeOnly?: boolean;
}): Promise<FinishMasterItem[]> {
  const { plantIds, q, activeOnly = false } = options ?? {};
  const query = q?.trim().toLowerCase();

  const finishes = await prisma.finishMaster.findMany({
    where: {
      ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
      ...(activeOnly ? { isActive: true } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { normalizedName: { contains: query, mode: "insensitive" } },
              { description: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      normalizedName: true,
      description: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      compatibilities: {
        where: { isActive: true },
        select: {
          product: {
            select: { id: true, name: true, sku: true },
          },
        },
      },
    },
    orderBy: [{ name: "asc" }, { createdAt: "desc" }],
  });

  return finishes.map((f) => ({
    id: f.id,
    name: f.name,
    normalizedName: f.normalizedName,
    description: f.description,
    isActive: f.isActive,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
    compatibleProducts: f.compatibilities.map((c) => c.product),
  }));
}

type MasterTx = Prisma.TransactionClient;

export type CreateOrReuseGradeInput = {
  plantId?: string;
  /** @deprecated Prefer productIds; kept for quick-add / single-product callers. */
  productId?: string;
  productIds?: string[];
  name: string;
  description?: string;
};

function uniqueProductIds(input: { productId?: string; productIds?: string[] }) {
  return [
    ...new Set([
      ...(input.productIds ?? []),
      ...(input.productId ? [input.productId] : []),
    ]),
  ];
}

async function syncGradeProductCompatibility(
  tx: MasterTx,
  gradeId: string,
  plantIds: string[],
  productIds: string[],
) {
  const desiredIds = [...new Set(productIds)];
  const products = desiredIds.length
    ? await tx.product.findMany({
        where: { id: { in: desiredIds }, plantId: { in: plantIds } },
        select: { id: true, plantId: true },
      })
    : [];
  if (products.length !== desiredIds.length) {
    throw new AppError(404, "NOT_FOUND", "Parent product not found.");
  }

  const existing = await tx.productGradeCompatibility.findMany({
    where: { gradeId },
    select: { id: true, productId: true, isActive: true },
  });
  const byProductId = new Map(existing.map((row) => [row.productId, row]));
  const desired = new Set(desiredIds);

  const toCreate: Prisma.ProductGradeCompatibilityCreateManyInput[] = [];
  const toActivate: string[] = [];
  const toDeactivate: string[] = [];

  for (const product of products) {
    const row = byProductId.get(product.id);
    if (!row) {
      toCreate.push({
        id: uuidv7(),
        plantId: product.plantId,
        productId: product.id,
        gradeId,
        isActive: true,
      });
    } else if (!row.isActive) {
      toActivate.push(row.id);
    }
  }
  for (const row of existing) {
    if (row.isActive && !desired.has(row.productId)) {
      toDeactivate.push(row.id);
    }
  }

  if (toCreate.length) {
    await tx.productGradeCompatibility.createMany({ data: toCreate, skipDuplicates: true });
  }
  if (toActivate.length) {
    await tx.productGradeCompatibility.updateMany({
      where: { id: { in: toActivate } },
      data: { isActive: true },
    });
  }
  if (toDeactivate.length) {
    await tx.productGradeCompatibility.updateMany({
      where: { id: { in: toDeactivate } },
      data: { isActive: false },
    });
  }

  return toCreate.length > 0 || toActivate.length > 0;
}

async function syncFinishProductCompatibility(
  tx: MasterTx,
  finishId: string,
  plantIds: string[],
  productIds: string[],
) {
  const desiredIds = [...new Set(productIds)];
  const products = desiredIds.length
    ? await tx.product.findMany({
        where: { id: { in: desiredIds }, plantId: { in: plantIds } },
        select: { id: true, plantId: true },
      })
    : [];
  if (products.length !== desiredIds.length) {
    throw new AppError(404, "NOT_FOUND", "Parent product not found.");
  }

  const existing = await tx.productFinishCompatibility.findMany({
    where: { finishId },
    select: { id: true, productId: true, isActive: true },
  });
  const byProductId = new Map(existing.map((row) => [row.productId, row]));
  const desired = new Set(desiredIds);

  const toCreate: Prisma.ProductFinishCompatibilityCreateManyInput[] = [];
  const toActivate: string[] = [];
  const toDeactivate: string[] = [];

  for (const product of products) {
    const row = byProductId.get(product.id);
    if (!row) {
      toCreate.push({
        id: uuidv7(),
        plantId: product.plantId,
        productId: product.id,
        finishId,
        isActive: true,
      });
    } else if (!row.isActive) {
      toActivate.push(row.id);
    }
  }
  for (const row of existing) {
    if (row.isActive && !desired.has(row.productId)) {
      toDeactivate.push(row.id);
    }
  }

  if (toCreate.length) {
    await tx.productFinishCompatibility.createMany({ data: toCreate, skipDuplicates: true });
  }
  if (toActivate.length) {
    await tx.productFinishCompatibility.updateMany({
      where: { id: { in: toActivate } },
      data: { isActive: true },
    });
  }
  if (toDeactivate.length) {
    await tx.productFinishCompatibility.updateMany({
      where: { id: { in: toDeactivate } },
      data: { isActive: false },
    });
  }

  return toCreate.length > 0 || toActivate.length > 0;
}

async function createOrReuseGradeInTx(
  tx: MasterTx,
  session: SessionUser,
  input: CreateOrReuseGradeInput,
  plantId: string,
) {
  const rawName = input.name.trim();
  const normalized = normalizeMasterName(rawName);

  let grade = await tx.gradeMaster.findUnique({
    where: { plantId_normalizedName: { plantId, normalizedName: normalized } },
  });

  let reused = false;
  if (grade) {
    reused = true;
    if (!grade.isActive) {
      throw new AppError(
        400,
        "INACTIVE_GRADE",
        `Grade "${grade.name}" is currently deleted. Please restore it in Grade Master before using.`,
      );
    }
  } else {
    try {
      grade = await tx.gradeMaster.create({
        data: {
          id: uuidv7(),
          plantId,
          name: rawName,
          normalizedName: normalized,
          description: input.description?.trim() || null,
          isActive: true,
          createdById: session.userId,
        },
      });
      await audit(tx, {
        userId: session.userId,
        action: "grade.create",
        resource: "grade_master",
        resourceId: grade.id,
        payload: { name: rawName, normalizedName: normalized },
      });
    } catch (error) {
      // Concurrent create of the same normalized name — reuse the winner.
      if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002") {
        grade = await tx.gradeMaster.findUnique({
          where: { plantId_normalizedName: { plantId, normalizedName: normalized } },
        });
        if (!grade) throw error;
        reused = true;
        if (!grade.isActive) {
          throw new AppError(
            400,
            "INACTIVE_GRADE",
            `Grade "${grade.name}" is currently deleted. Please restore it in Grade Master before using.`,
          );
        }
      } else {
        throw error;
      }
    }
  }

  let createdCompatibility = false;
  const productIds = uniqueProductIds(input);

  if (productIds.length) {
    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, plantId: true },
    });
    if (products.length !== productIds.length) {
      throw new AppError(404, "NOT_FOUND", "Parent product not found.");
    }

    const existingCompats = await tx.productGradeCompatibility.findMany({
      where: { gradeId: grade.id, productId: { in: productIds } },
      select: { id: true, productId: true, isActive: true },
    });
    const compatByProductId = new Map(existingCompats.map((row) => [row.productId, row]));

    const toCreate: Prisma.ProductGradeCompatibilityCreateManyInput[] = [];
    const toReactivateIds: string[] = [];
    for (const product of products) {
      const existingCompat = compatByProductId.get(product.id);
      if (!existingCompat) {
        toCreate.push({
          id: uuidv7(),
          plantId: product.plantId,
          productId: product.id,
          gradeId: grade.id,
          isActive: true,
        });
      } else if (!existingCompat.isActive) {
        toReactivateIds.push(existingCompat.id);
      }
    }

    if (toCreate.length) {
      await tx.productGradeCompatibility.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
      createdCompatibility = true;
    }
    if (toReactivateIds.length) {
      await tx.productGradeCompatibility.updateMany({
        where: { id: { in: toReactivateIds } },
        data: { isActive: true },
      });
      createdCompatibility = true;
    }
  }

  return {
    grade: {
      id: grade.id,
      name: grade.name,
      normalizedName: grade.normalizedName,
      description: grade.description,
      isActive: grade.isActive,
    },
    reused,
    createdCompatibility,
  };
}

/**
 * Create or reuse a Grade Master record and associate compatibility with the product.
 */
export async function createOrReuseGrade(
  session: SessionUser,
  input: CreateOrReuseGradeInput,
  tx?: MasterTx,
) {
  allowAny(session, "plant.manage", "lead.manage");
  const rawName = input.name?.trim();
  if (!rawName || rawName.length < 1 || rawName.length > 80) {
    throw new AppError(400, "VALIDATION", "Grade name is required (1-80 characters).");
  }

  const plantId = input.plantId || primaryPlant(session);
  if (tx) return createOrReuseGradeInTx(tx, session, { ...input, name: rawName }, plantId);
  return prisma.$transaction(
    (inner) => createOrReuseGradeInTx(inner, session, { ...input, name: rawName }, plantId),
    MASTER_TX_OPTS,
  );
}

/**
 * Create or reuse a Finish Master record and associate compatibility with the product.
 */
export type CreateOrReuseFinishInput = {
  plantId?: string;
  /** @deprecated Prefer productIds; kept for quick-add / single-product callers. */
  productId?: string;
  productIds?: string[];
  name: string;
  description?: string;
};

async function createOrReuseFinishInTx(
  tx: MasterTx,
  session: SessionUser,
  input: CreateOrReuseFinishInput,
  plantId: string,
) {
  const rawName = input.name.trim();
  const normalized = normalizeMasterName(rawName);

  let finish = await tx.finishMaster.findUnique({
    where: { plantId_normalizedName: { plantId, normalizedName: normalized } },
  });

  let reused = false;
  if (finish) {
    reused = true;
    if (!finish.isActive) {
      throw new AppError(
        400,
        "INACTIVE_FINISH",
        `Finish "${finish.name}" is currently deleted. Please restore it in Finish Master before using.`,
      );
    }
  } else {
    try {
      finish = await tx.finishMaster.create({
        data: {
          id: uuidv7(),
          plantId,
          name: rawName,
          normalizedName: normalized,
          description: input.description?.trim() || null,
          isActive: true,
          createdById: session.userId,
        },
      });
      await audit(tx, {
        userId: session.userId,
        action: "finish.create",
        resource: "finish_master",
        resourceId: finish.id,
        payload: { name: rawName, normalizedName: normalized },
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002") {
        finish = await tx.finishMaster.findUnique({
          where: { plantId_normalizedName: { plantId, normalizedName: normalized } },
        });
        if (!finish) throw error;
        reused = true;
        if (!finish.isActive) {
          throw new AppError(
            400,
            "INACTIVE_FINISH",
            `Finish "${finish.name}" is currently deleted. Please restore it in Finish Master before using.`,
          );
        }
      } else {
        throw error;
      }
    }
  }

  let createdCompatibility = false;
  const productIds = uniqueProductIds(input);

  if (productIds.length) {
    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, plantId: true },
    });
    if (products.length !== productIds.length) {
      throw new AppError(404, "NOT_FOUND", "Parent product not found.");
    }

    const existingCompats = await tx.productFinishCompatibility.findMany({
      where: { finishId: finish.id, productId: { in: productIds } },
      select: { id: true, productId: true, isActive: true },
    });
    const compatByProductId = new Map(existingCompats.map((row) => [row.productId, row]));

    const toCreate: Prisma.ProductFinishCompatibilityCreateManyInput[] = [];
    const toReactivateIds: string[] = [];
    for (const product of products) {
      const existingCompat = compatByProductId.get(product.id);
      if (!existingCompat) {
        toCreate.push({
          id: uuidv7(),
          plantId: product.plantId,
          productId: product.id,
          finishId: finish.id,
          isActive: true,
        });
      } else if (!existingCompat.isActive) {
        toReactivateIds.push(existingCompat.id);
      }
    }

    if (toCreate.length) {
      await tx.productFinishCompatibility.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
      createdCompatibility = true;
    }
    if (toReactivateIds.length) {
      await tx.productFinishCompatibility.updateMany({
        where: { id: { in: toReactivateIds } },
        data: { isActive: true },
      });
      createdCompatibility = true;
    }
  }

  return {
    finish: {
      id: finish.id,
      name: finish.name,
      normalizedName: finish.normalizedName,
      description: finish.description,
      isActive: finish.isActive,
    },
    reused,
    createdCompatibility,
  };
}

/**
 * Create or reuse a Finish Master record and associate compatibility with the product.
 */
export async function createOrReuseFinish(
  session: SessionUser,
  input: CreateOrReuseFinishInput,
  tx?: MasterTx,
) {
  allowAny(session, "plant.manage", "lead.manage");
  const rawName = input.name?.trim();
  if (!rawName || rawName.length < 1 || rawName.length > 80) {
    throw new AppError(400, "VALIDATION", "Finish name is required (1-80 characters).");
  }

  const plantId = input.plantId || primaryPlant(session);
  if (tx) return createOrReuseFinishInTx(tx, session, { ...input, name: rawName }, plantId);
  return prisma.$transaction(
    (inner) => createOrReuseFinishInTx(inner, session, { ...input, name: rawName }, plantId),
    MASTER_TX_OPTS,
  );
}

/**
 * Update an existing Grade Master record.
 */
export async function updateGrade(
  session: SessionUser,
  id: string,
  input: {
    name?: string;
    description?: string | null;
    isActive?: boolean;
    productIds?: string[];
  },
) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.gradeMaster.findFirst({
      where: { id, plantId: { in: plantIds } },
    });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Grade master record not found.");

    const data: Prisma.GradeMasterUpdateInput = {};

    if (input.name !== undefined) {
      const rawName = input.name.trim();
      if (!rawName || rawName.length > 80) throw new AppError(400, "VALIDATION", "Valid grade name is required.");
      const normalized = normalizeMasterName(rawName);
      if (normalized !== existing.normalizedName) {
        const collision = await tx.gradeMaster.findFirst({
          where: { plantId: existing.plantId, normalizedName: normalized, id: { not: id } },
        });
        if (collision) throw new AppError(409, "DUPLICATE", `A grade with name "${collision.name}" already exists.`);
        data.name = rawName;
        data.normalizedName = normalized;
      } else {
        data.name = rawName;
      }
    }

    if (input.description !== undefined) {
      data.description = input.description?.trim() || null;
    }

    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }

    const updated = await tx.gradeMaster.update({
      where: { id },
      data,
    });

    if (input.productIds !== undefined) {
      await syncGradeProductCompatibility(tx, id, plantIds, input.productIds);
    }

    await audit(tx, {
      userId: session.userId,
      action: "grade.update",
      resource: "grade_master",
      resourceId: id,
      payload: { updates: input },
    });

    return updated;
  }, MASTER_TX_OPTS);
}

/**
 * Update an existing Finish Master record.
 */
export async function updateFinish(
  session: SessionUser,
  id: string,
  input: {
    name?: string;
    description?: string | null;
    isActive?: boolean;
    productIds?: string[];
  },
) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.finishMaster.findFirst({
      where: { id, plantId: { in: plantIds } },
    });
    if (!existing) throw new AppError(404, "NOT_FOUND", "Finish master record not found.");

    const data: Prisma.FinishMasterUpdateInput = {};

    if (input.name !== undefined) {
      const rawName = input.name.trim();
      if (!rawName || rawName.length > 80) throw new AppError(400, "VALIDATION", "Valid finish name is required.");
      const normalized = normalizeMasterName(rawName);
      if (normalized !== existing.normalizedName) {
        const collision = await tx.finishMaster.findFirst({
          where: { plantId: existing.plantId, normalizedName: normalized, id: { not: id } },
        });
        if (collision) throw new AppError(409, "DUPLICATE", `A finish with name "${collision.name}" already exists.`);
        data.name = rawName;
        data.normalizedName = normalized;
      } else {
        data.name = rawName;
      }
    }

    if (input.description !== undefined) {
      data.description = input.description?.trim() || null;
    }

    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }

    const updated = await tx.finishMaster.update({
      where: { id },
      data,
    });

    if (input.productIds !== undefined) {
      await syncFinishProductCompatibility(tx, id, plantIds, input.productIds);
    }

    await audit(tx, {
      userId: session.userId,
      action: "finish.update",
      resource: "finish_master",
      resourceId: id,
      payload: { updates: input },
    });

    return updated;
  }, MASTER_TX_OPTS);
}

/**
 * Set product-grade compatibility mapping (associate or remove).
 */
export async function setProductGradeCompatibility(
  session: SessionUser,
  input: {
    productId: string;
    gradeId: string;
    isActive: boolean;
  },
) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);

  const product = await prisma.product.findFirst({
    where: { id: input.productId, plantId: { in: plantIds } },
  });
  if (!product) throw new AppError(404, "NOT_FOUND", "Product not found.");

  const grade = await prisma.gradeMaster.findFirst({
    where: { id: input.gradeId, plantId: { in: plantIds } },
  });
  if (!grade) throw new AppError(404, "NOT_FOUND", "Grade not found.");

  const existing = await prisma.productGradeCompatibility.findUnique({
    where: { productId_gradeId: { productId: input.productId, gradeId: input.gradeId } },
  });

  if (existing) {
    const updated = await prisma.productGradeCompatibility.update({
      where: { id: existing.id },
      data: { isActive: input.isActive },
    });
    return updated;
  }

  const created = await prisma.productGradeCompatibility.create({
    data: {
      id: uuidv7(),
      plantId: product.plantId,
      productId: input.productId,
      gradeId: input.gradeId,
      isActive: input.isActive,
    },
  });
  return created;
}

/**
 * Set product-finish compatibility mapping (associate or remove).
 */
export async function setProductFinishCompatibility(
  session: SessionUser,
  input: {
    productId: string;
    finishId: string;
    isActive: boolean;
  },
) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);

  const product = await prisma.product.findFirst({
    where: { id: input.productId, plantId: { in: plantIds } },
  });
  if (!product) throw new AppError(404, "NOT_FOUND", "Product not found.");

  const finish = await prisma.finishMaster.findFirst({
    where: { id: input.finishId, plantId: { in: plantIds } },
  });
  if (!finish) throw new AppError(404, "NOT_FOUND", "Finish not found.");

  const existing = await prisma.productFinishCompatibility.findUnique({
    where: { productId_finishId: { productId: input.productId, finishId: input.finishId } },
  });

  if (existing) {
    const updated = await prisma.productFinishCompatibility.update({
      where: { id: existing.id },
      data: { isActive: input.isActive },
    });
    return updated;
  }

  const created = await prisma.productFinishCompatibility.create({
    data: {
      id: uuidv7(),
      plantId: product.plantId,
      productId: input.productId,
      finishId: input.finishId,
      isActive: input.isActive,
    },
  });
  return created;
}

/**
 * Server-side validation of grade and finish compatibility for a specification/variant.
 * Throws AppError(400, "VALIDATION", ...) if incompatible.
 * Returns resolved gradeId and finishId.
 */
export async function validateSpecificationCompatibility(
  db: Prisma.TransactionClient | typeof prisma,
  input: {
    productId: string;
    grade?: string | null;
    finish?: string | null;
  },
): Promise<{ gradeId: string | null; finishId: string | null; gradeName: string | null; finishName: string | null }> {
  let gradeId: string | null = null;
  let gradeName: string | null = null;
  let finishId: string | null = null;
  let finishName: string | null = null;

  const product = await db.product.findUnique({
    where: { id: input.productId },
    select: { id: true, name: true, plantId: true },
  });
  if (!product) throw new AppError(404, "NOT_FOUND", "Product not found.");

  if (input.grade?.trim()) {
    const norm = normalizeMasterName(input.grade);
    // Find active compatibility for this product and grade
    const compat = await db.productGradeCompatibility.findFirst({
      where: {
        productId: input.productId,
        isActive: true,
        grade: {
          normalizedName: norm,
          isActive: true,
        },
      },
      include: { grade: true },
    });

    if (!compat) {
      throw new AppError(
        400,
        "VALIDATION",
        `Grade "${input.grade}" is not configured as a compatible active grade for "${product.name}".`,
      );
    }
    gradeId = compat.grade.id;
    gradeName = compat.grade.name;
  }

  if (input.finish?.trim()) {
    const norm = normalizeMasterName(input.finish);
    // Find active compatibility for this product and finish
    const compat = await db.productFinishCompatibility.findFirst({
      where: {
        productId: input.productId,
        isActive: true,
        finish: {
          normalizedName: norm,
          isActive: true,
        },
      },
      include: { finish: true },
    });

    if (!compat) {
      throw new AppError(
        400,
        "VALIDATION",
        `Finish "${input.finish}" is not configured as a compatible active finish for "${product.name}".`,
      );
    }
    finishId = compat.finish.id;
    finishName = compat.finish.name;
  }

  return { gradeId, finishId, gradeName, finishName };
}
