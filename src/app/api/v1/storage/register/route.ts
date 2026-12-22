import { requirePermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { createFileAssetRecord } from "@/lib/storage/file-asset-repo";
import { assertR2Configured } from "@/lib/storage/r2-client";
import { getFileMetadata, getPublicUrl } from "@/lib/storage/storage-service";
import type { StorageModule, StorageVisibility } from "@/lib/storage/storage-types";
import { isR2ObjectKey, STORAGE_ROOT_PREFIX } from "@/lib/storage/upload-config";
import { z } from "zod";

export const runtime = "nodejs";

const bodySchema = z.object({
  objectKey: z.string().min(1).max(500),
  originalName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(200),
  module: z.enum([
    "leads",
    "sales",
    "purchasing",
    "inventory",
    "production",
    "masters",
    "users",
    "company",
    "general",
  ]),
  purpose: z.string().max(80).optional().nullable(),
  entityId: z.string().max(80).optional().nullable(),
  visibility: z.enum(["private", "public"]).optional(),
});

/** Persist FileAsset after a successful direct-to-R2 signed upload. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertR2Configured();
    const session = await requirePermission("lead.manage");
    const plantIds = await plantIdsForSession(session);
    const plantId = plantIds[0] ?? null;
    const body = await readJson(request, bodySchema);

    if(body.module==="purchasing" || body.objectKey.startsWith(STORAGE_ROOT_PREFIX+"/purchasing/"))
      throw new AppError(403,"FORBIDDEN","Use the private receipt upload.");
    if (!isR2ObjectKey(body.objectKey) || !body.objectKey.startsWith(`${STORAGE_ROOT_PREFIX}/`)) {
      throw new AppError(400, "VALIDATION", "Invalid object key.");
    }

    const head = await getFileMetadata(body.objectKey);
    const visibility: StorageVisibility = body.visibility === "public" ? "public" : "private";
    if (visibility === "public" && body.module !== "company" && body.module !== "masters") {
      throw new AppError(400, "VALIDATION", "Public visibility is restricted.");
    }

    const asset = await createFileAssetRecord({
      storage: {
        objectKey: body.objectKey,
        originalName: body.originalName,
        mimeType: body.mimeType || head.mimeType,
        sizeBytes: head.sizeBytes,
        visibility,
        publicUrl: getPublicUrl(body.objectKey, visibility),
      },
      module: body.module as StorageModule,
      entityId: body.entityId,
      purpose: body.purpose,
      uploadedById: session.userId,
      plantId,
    });

    return jsonData({
      id: asset.id,
      objectKey: asset.objectKey,
      url: `/api/v1/storage/files/${asset.id}`,
      downloadUrl: `/api/v1/storage/download/${asset.id}`,
      publicUrl: asset.publicUrl,
    });
  } catch (error) {
    return jsonError(error);
  }
}
