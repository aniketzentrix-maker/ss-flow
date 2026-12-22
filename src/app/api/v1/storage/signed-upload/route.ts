import { requirePermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { assertSafeUpload, fileExtension, sanitizeOriginalFilename } from "@/lib/storage/file-validation";
import { assertR2Configured } from "@/lib/storage/r2-client";
import { createSignedUploadUrl } from "@/lib/storage/storage-service";
import type { StorageModule } from "@/lib/storage/storage-types";
import { buildObjectKey, DEFAULT_SIGNED_URL_TTL_SECONDS } from "@/lib/storage/upload-config";
import { z } from "zod";

export const runtime = "nodejs";

const bodySchema = z.object({
  originalName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(200),
  sizeBytes: z.number().int().positive(),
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
  purpose: z.string().max(80).optional(),
  entityId: z.string().max(80).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertR2Configured();
    const session = await requirePermission("lead.manage");
    const plantIds = await plantIdsForSession(session);
    const plantId = plantIds[0] ?? null;
    const body = await readJson(request, bodySchema);

    if(body.module==="purchasing") throw new AppError(403,"FORBIDDEN","Use the private receipt upload.");
    const originalName = sanitizeOriginalFilename(body.originalName);
    assertSafeUpload({
      originalName,
      mimeType: body.mimeType,
      sizeBytes: body.sizeBytes,
      profile: "general",
    });

    const fileId = uuidv7();
    const objectKey = buildObjectKey({
      module: body.module as StorageModule,
      entityId: body.entityId,
      plantId,
      purpose: body.purpose || "files",
      fileId,
      extension: fileExtension(originalName),
    });

    const signed = await createSignedUploadUrl({
      objectKey,
      mimeType: body.mimeType,
      expiresInSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
    });

    return jsonData({
      objectKey,
      uploadUrl: signed.url,
      expiresAt: signed.expiresAt.toISOString(),
      originalName,
      mimeType: body.mimeType,
      // Client must call POST /api/v1/storage/register after successful PUT to persist FileAsset.
      registerHint: "POST /api/v1/storage/register with objectKey after upload completes",
      uploadedById: session.userId,
    });
  } catch (error) {
    return jsonError(error);
  }
}
