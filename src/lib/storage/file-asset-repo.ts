import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import type { StorageObject, StorageModule, StorageVisibility } from "@/lib/storage/storage-types";
import { deleteFile } from "@/lib/storage/storage-service";

export async function createFileAssetRecord(input: {
  storage: StorageObject;
  module: StorageModule;
  entityId?: string | null;
  purpose?: string | null;
  uploadedById?: string | null;
  plantId?: string | null;
  id?: string;
}) {
  return prisma.fileAsset.create({
    data: {
      id: input.id ?? uuidv7(),
      objectKey: input.storage.objectKey,
      originalName: input.storage.originalName,
      mimeType: input.storage.mimeType,
      sizeBytes: input.storage.sizeBytes,
      publicUrl: input.storage.publicUrl,
      module: input.module,
      entityId: input.entityId ?? null,
      purpose: input.purpose ?? null,
      visibility: input.storage.visibility,
      uploadedById: input.uploadedById ?? null,
      plantId: input.plantId ?? null,
    },
  });
}

/**
 * Delete DB row + R2 object. Compensates: if DB delete succeeds but R2 fails, log only.
 */
export async function deleteFileAssetById(id: string, plantIds?: string[]) {
  const record = await prisma.fileAsset.findFirst({
    where: {
      id,
      module: { not: "purchasing" },
      ...(plantIds?.length ? { plantId: { in: plantIds } } : {}),
    },
  });
  if (!record) return null;

  await prisma.fileAsset.delete({ where: { id: record.id } });
  try {
    await deleteFile(record.objectKey);
  } catch (error) {
    console.error("[storage] Orphan R2 object after FileAsset delete", record.objectKey, error);
  }
  return record;
}

export async function findFileAssetForAccess(id: string, plantIds: string[]) {
  return prisma.fileAsset.findFirst({
    where: {
      id,
      OR: [{ plantId: { in: plantIds } }, { plantId: null }],
    },
  });
}

export type { StorageVisibility };
