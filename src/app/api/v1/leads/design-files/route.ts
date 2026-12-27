import { requireLeadPermission } from "@/modules/leads/lead-permission";
import { leadScope } from "@/modules/leads/access";
import path from "node:path";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { requireAnyPermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError } from "@/lib/api";
import { prisma } from "@/db";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import {
  DESIGN_FILE_FORMAT_HINT,
  DESIGN_FILE_MAX_BYTES,
  DESIGN_FILE_MAX_COUNT,
  designFileExtension,
  isAllowedDesignFile,
} from "@/lib/domain/product-spec-fields";
import { createFileAssetRecord } from "@/lib/storage/file-asset-repo";
import { isR2Configured } from "@/lib/storage/r2-client";
import {
  deleteFile,
  getObjectBuffer,
  uploadFile,
} from "@/lib/storage/storage-service";
import { isR2ObjectKey } from "@/lib/storage/upload-config";

export const runtime = "nodejs";

function localDesignStoragePath() {
  return path.join(process.cwd(), ".data", "lead-design-files");
}

function legacyPublicDesignStoragePath() {
  return path.join(process.cwd(), "public", "uploads", "leads", "design-files");
}

async function readLegacyLocalFile(storageKey: string): Promise<Buffer> {
  const basename = path.basename(storageKey);
  try {
    return await readFile(path.join(localDesignStoragePath(), basename));
  } catch {
    return await readFile(path.join(legacyPublicDesignStoragePath(), basename));
  }
}

async function deleteLegacyLocalFile(storageKey: string) {
  const basename = path.basename(storageKey);
  await Promise.all([
    unlink(path.join(localDesignStoragePath(), basename)).catch(() => undefined),
    unlink(path.join(legacyPublicDesignStoragePath(), basename)).catch(() => undefined),
  ]);
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireLeadPermission("lead.manage");
    const plantIds = await plantIdsForSession(session);
    const plantId = plantIds[0];
    if (!plantId) throw new AppError(403, "FORBIDDEN", "No plant is assigned to this user.");

    const contentLength = Number(request.headers.get("content-length") ?? 0);
    const maxRequestBytes = DESIGN_FILE_MAX_COUNT * (DESIGN_FILE_MAX_BYTES + 1024);
    if (contentLength > maxRequestBytes) {
      throw new AppError(413, "VALIDATION", "Upload is too large. Maximum total size is 50 MB.");
    }

    const formData = await request.formData();
    const files = formData.getAll("files").concat(formData.getAll("file"));
    const uploadFiles = files.filter(
      (item): item is File => typeof item !== "string" && item.size > 0,
    );

    if (uploadFiles.length === 0) {
      throw new AppError(400, "VALIDATION", "No files provided for upload.");
    }
    if (uploadFiles.length > DESIGN_FILE_MAX_COUNT) {
      throw new AppError(
        400,
        "VALIDATION",
        `Maximum ${DESIGN_FILE_MAX_COUNT} files can be uploaded at once.`,
      );
    }

    const invalidFile = uploadFiles.find(
      (file) => !isAllowedDesignFile({ name: file.name, type: file.type, size: file.size }),
    );
    if (invalidFile) {
      throw new AppError(
        400,
        "VALIDATION",
        `File "${invalidFile.name}" is not supported. Allowed formats: ${DESIGN_FILE_FORMAT_HINT} under 10MB.`,
      );
    }

    const useR2 = isR2Configured();
    if (!useR2) {
      console.warn(
        "[storage] R2 is not configured — falling back to local .data storage for lead design files.",
      );
    }

    const savedRecords: Array<{
      id: string;
      originalName: string;
      sizeBytes: number;
      mimeType: string;
      url: string;
      storage: "r2" | "local";
    }> = [];
    const uploadedObjectKeys: string[] = [];
    const writtenLocalPaths: string[] = [];

    try {
      for (const file of uploadFiles) {
        const fileId = uuidv7();
        const buffer = Buffer.from(await file.arrayBuffer());
        const baseName = path.basename(file.name).replace(/[^a-zA-Z0-9._-]/g, "_");

        let storageKey: string;
        let mimeType = file.type || "application/octet-stream";

        if (useR2) {
          const stored = await uploadFile(
            {
              body: buffer,
              originalName: baseName,
              mimeType,
              sizeBytes: buffer.length,
              module: "leads",
              plantId,
              purpose: "design-files",
              visibility: "private",
              uploadedById: session.userId,
            },
            { profile: "design-files", maxBytes: DESIGN_FILE_MAX_BYTES },
          );
          storageKey = stored.objectKey;
          mimeType = stored.mimeType;
          uploadedObjectKeys.push(storageKey);

          const record = await prisma.leadDesignFile.create({
            data: {
              id: fileId,
              plantId,
              uploadedById: session.userId,
              originalName: stored.originalName,
              storageKey,
              mimeType,
              sizeBytes: stored.sizeBytes,
            },
          });

          await createFileAssetRecord({
            id: fileId,
            storage: stored,
            module: "leads",
            purpose: "design-files",
            uploadedById: session.userId,
            plantId,
          }).catch((error) => {
            console.error("[storage] FileAsset registry write failed (LeadDesignFile kept)", error);
          });

          savedRecords.push({
            id: record.id,
            originalName: record.originalName,
            sizeBytes: record.sizeBytes,
            mimeType: record.mimeType,
            url: `/api/v1/leads/design-files?id=${record.id}`,
            storage: "r2",
          });
        } else {
          // Dev fallback when R2 env is missing — same private API URL contract.
          const uploadDir = localDesignStoragePath();
          await mkdir(uploadDir, { recursive: true });
          const ext = designFileExtension(file.name);
          storageKey = `${fileId}-${Date.now()}.${ext || "bin"}`;
          const destination = path.join(uploadDir, storageKey);
          await writeFile(destination, buffer, { flag: "wx" });
          writtenLocalPaths.push(destination);

          const record = await prisma.leadDesignFile.create({
            data: {
              id: fileId,
              plantId,
              uploadedById: session.userId,
              originalName: baseName,
              storageKey,
              mimeType,
              sizeBytes: file.size,
            },
          });

          savedRecords.push({
            id: record.id,
            originalName: record.originalName,
            sizeBytes: record.sizeBytes,
            mimeType: record.mimeType,
            url: `/api/v1/leads/design-files?id=${record.id}`,
            storage: "local",
          });
        }
      }
    } catch (error) {
      await prisma.leadDesignFile
        .deleteMany({ where: { id: { in: savedRecords.map((file) => file.id) } } })
        .catch(() => undefined);
      await prisma.fileAsset
        .deleteMany({ where: { id: { in: savedRecords.map((file) => file.id) } } })
        .catch(() => undefined);
      await Promise.all(
        uploadedObjectKeys.map((key) => deleteFile(key).catch(() => undefined)),
      );
      await Promise.all(
        writtenLocalPaths.map((filePath) => unlink(filePath).catch(() => undefined)),
      );
      if (error instanceof AppError) throw error;
      console.error("[storage] Lead design file upload failed", error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Design file upload failed. Check R2_ENDPOINT / R2 credentials and retry.";
      throw new AppError(502, "STORAGE_UPLOAD_FAILED", message);
    }

    return jsonData({ files: savedRecords, storageProvider: useR2 ? "r2" : "local" });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireLeadPermission("lead.manage");
    const plantIds = await plantIdsForSession(session);
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new AppError(400, "VALIDATION", "Design file ID is required.");

    const record = await prisma.leadDesignFile.findFirst({
      where: {
        id,
        plantId: { in: plantIds },
        uploadedById: session.userId,
        leadItemId: null,
      },
    });
    if (!record) throw new AppError(404, "NOT_FOUND", "Unattached design file not found.");

    await prisma.leadDesignFile.delete({ where: { id: record.id } });
    await prisma.fileAsset.deleteMany({ where: { id: record.id } }).catch(() => undefined);

    if (isR2ObjectKey(record.storageKey)) {
      await deleteFile(record.storageKey).catch((error) => {
        console.error("[storage] Failed to delete R2 design file", record.storageKey, error);
      });
    } else {
      await deleteLegacyLocalFile(record.storageKey);
    }

    return jsonData({ id: record.id, deleted: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireAnyPermission("lead.manage", "lead.view");
    const plantIds = await plantIdsForSession(session);
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new AppError(400, "VALIDATION", "Design file ID is required.");

    const record = await prisma.leadDesignFile.findFirst({
      where: { id, plantId: { in: plantIds }, OR: [
        { leadItemId: null, uploadedById: session.userId },
        { leadItem: { lead: leadScope(session) } },
      ] },
    });
    if (!record) throw new AppError(404, "NOT_FOUND", "Design file not found.");

    let contents: Buffer;
    if (isR2ObjectKey(record.storageKey)) {
      const object = await getObjectBuffer(record.storageKey);
      contents = object.body;
    } else {
      contents = await readLegacyLocalFile(record.storageKey);
    }

    const filename = encodeURIComponent(record.originalName);
    return new Response(new Uint8Array(contents), {
      headers: {
        "Content-Type": record.mimeType,
        "Content-Length": String(contents.length),
        "Content-Disposition": `inline; filename*=UTF-8''${filename}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
