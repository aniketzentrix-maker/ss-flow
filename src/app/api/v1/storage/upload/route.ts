import { requirePermission } from "@/lib/rbac/authz";
import { requireAnyPermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { createFileAssetRecord } from "@/lib/storage/file-asset-repo";
import { assertR2Configured } from "@/lib/storage/r2-client";
import { deleteFile, uploadFile } from "@/lib/storage/storage-service";
import type { StorageModule, StorageVisibility } from "@/lib/storage/storage-types";
import { DEFAULT_MAX_UPLOAD_BYTES, DEFAULT_MAX_UPLOAD_COUNT } from "@/lib/storage/upload-config";

export const runtime = "nodejs";

const MODULES = new Set<StorageModule>([
  "leads",
  "sales",
  "purchasing",
  "inventory",
  "production",
  "masters",
  "users",
  "company",
  "general",
]);

export async function POST(request: Request) {
  const uploadedKeys: string[] = [];
  try {
    assertSameOrigin(request);
    assertR2Configured();
    const session = await requireAnyPermission("lead.manage", "purchase.manage");
    const plantIds = await plantIdsForSession(session);
    const plantId = plantIds[0] ?? null;

    const formData = await request.formData();
    const moduleRaw = String(formData.get("module") ?? "general");
    const purpose = String(formData.get("purpose") ?? "files");
    const entityId = String(formData.get("entityId") ?? "") || null;
    const visibilityRaw = String(formData.get("visibility") ?? "private");
    const visibility: StorageVisibility = visibilityRaw === "public" ? "public" : "private";

    if (!MODULES.has(moduleRaw as StorageModule)) {
      throw new AppError(400, "VALIDATION", `Unknown storage module "${moduleRaw}".`);
    }
    const storageModule = moduleRaw as StorageModule;
    requirePermission(session, storageModule === "purchasing" ? "purchase.manage" : "lead.manage");
    if (storageModule === "purchasing" && (!plantId || purpose !== "grn" || entityId))
      throw new AppError(400, "VALIDATION", "Upload a private GRN document.");

    // Public only for explicitly non-sensitive company/masters assets.
    if (visibility === "public" && storageModule !== "company" && storageModule !== "masters") {
      throw new AppError(400, "VALIDATION", "Public visibility is only allowed for company/masters assets.");
    }

    const files = formData.getAll("files").concat(formData.getAll("file"));
    const uploadFiles = files.filter((item): item is File => typeof item !== "string" && item.size > 0);
    if (uploadFiles.length === 0) {
      throw new AppError(400, "VALIDATION", "No files provided for upload.");
    }
    if (uploadFiles.length > DEFAULT_MAX_UPLOAD_COUNT) {
      throw new AppError(400, "VALIDATION", `Maximum ${DEFAULT_MAX_UPLOAD_COUNT} files per request.`);
    }

    const saved = [];
    for (const file of uploadFiles) {
      if (
        storageModule === "purchasing" &&
        (file.size > DEFAULT_MAX_UPLOAD_BYTES ||
          !(
            (/\.pdf$/i.test(file.name) && file.type === "application/pdf") ||
            (/\.jpe?g$/i.test(file.name) && file.type === "image/jpeg") ||
            (/\.png$/i.test(file.name) && file.type === "image/png")
          ))
      )
        throw new AppError(400, "VALIDATION", "Use a PDF, JPEG or PNG up to 10 MB.");
      const buffer = Buffer.from(await file.arrayBuffer());
      const stored = await uploadFile(
        {
          body: buffer,
          originalName: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: buffer.length,
          module: storageModule,
          entityId,
          purpose,
          visibility,
          uploadedById: session.userId,
          plantId,
        },
        { profile: "general", maxBytes: DEFAULT_MAX_UPLOAD_BYTES },
      );
      uploadedKeys.push(stored.objectKey);

      const asset = await createFileAssetRecord({
        storage: stored,
        module: storageModule,
        entityId,
        purpose,
        uploadedById: session.userId,
        plantId,
      });

      saved.push({
        id: asset.id,
        objectKey: asset.objectKey,
        originalName: asset.originalName,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        visibility: asset.visibility,
        publicUrl: asset.publicUrl,
        url: `/api/v1/storage/files/${asset.id}`,
        downloadUrl: `/api/v1/storage/download/${asset.id}`,
      });
    }

    return jsonData({ files: saved });
  } catch (error) {
    await Promise.all(uploadedKeys.map((key) => deleteFile(key).catch(() => undefined)));
    return jsonError(error);
  }
}
