import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import {
  assertSafeUpload,
  fileExtension,
  sanitizeOriginalFilename,
  type AllowedUploadProfile,
} from "@/lib/storage/file-validation";
import {
  assertR2Configured,
  getR2Bucket,
  getR2Client,
  getR2Config,
  isR2Configured,
} from "@/lib/storage/r2-client";
import {
  STORAGE_ROOT_PREFIX,
  buildObjectKey,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  defaultVisibilityForModule,
} from "@/lib/storage/upload-config";
import type {
  SignedUrlResult,
  StorageObject,
  StorageUploadInput,
  StorageVisibility,
} from "@/lib/storage/storage-types";

// A public CDN on the shared bucket would bypass authenticated downloads.
function objectBucket(key:string) {
  const shared=getR2Bucket();
  if (!key.startsWith(STORAGE_ROOT_PREFIX+"/purchasing/") || !key.includes("/grn/")) return shared;
  const privateBucket=process.env.R2_GRN_PRIVATE_BUCKET?.trim();
  if (getR2Config().publicBaseUrl && (!privateBucket || privateBucket===shared)) {
    throw new AppError(503,"PRIVATE_STORAGE_REQUIRED","Configure a private R2_GRN_PRIVATE_BUCKET for receipt documents.");
  }
  return privateBucket || shared;
}

function asciiMetadata(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, "_").slice(0, 200);
}

export function getPublicUrl(objectKey: string, visibility: StorageVisibility = "private"): string | null {
  const config = getR2Config();
  if (visibility !== "public" || !config.publicBaseUrl) return null;
  return `${config.publicBaseUrl}/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

export async function uploadFile(
  input: StorageUploadInput,
  options?: { profile?: AllowedUploadProfile; maxBytes?: number },
): Promise<StorageObject> {
  assertR2Configured();
  const originalName = sanitizeOriginalFilename(input.originalName);
  const body = Buffer.isBuffer(input.body) ? input.body : Buffer.from(input.body);

  assertSafeUpload({
    originalName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes || body.length,
    body,
    profile: options?.profile,
    maxBytes: options?.maxBytes,
  });

  const visibility = input.visibility ?? defaultVisibilityForModule(input.module);
  const fileId = uuidv7();
  const objectKey = buildObjectKey({
    module: input.module,
    entityId: input.entityId,
    plantId: input.plantId,
    purpose: input.purpose,
    fileId,
    extension: fileExtension(originalName),
  });

  const client = getR2Client();
  const bucket = objectBucket(objectKey);
  const meta: Record<string, string> = {
    "original-name": asciiMetadata(originalName),
    module: asciiMetadata(input.module),
    visibility,
  };
  if (input.entityId) meta["entity-id"] = asciiMetadata(input.entityId);
  if (input.uploadedById) meta["uploaded-by"] = asciiMetadata(input.uploadedById);
  if (input.metadata) {
    for (const [k, v] of Object.entries(input.metadata)) {
      meta[asciiMetadata(k)] = asciiMetadata(v);
    }
  }

  const result = await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: body,
      ContentType: input.mimeType || "application/octet-stream",
      ContentLength: body.length,
      Metadata: meta,
    }),
  );

  return {
    objectKey,
    originalName,
    mimeType: input.mimeType || "application/octet-stream",
    sizeBytes: body.length,
    visibility,
    publicUrl: getPublicUrl(objectKey, visibility),
    etag: result.ETag,
  };
}

export async function deleteFile(objectKey: string): Promise<void> {
  assertR2Configured();
  if (!objectKey?.trim()) {
    throw new AppError(400, "VALIDATION", "objectKey is required.");
  }
  await getR2Client().send(
    new DeleteObjectCommand({
      Bucket: objectBucket(objectKey),
      Key: objectKey,
    }),
  );
}

export async function replaceFile(
  existingObjectKey: string,
  input: StorageUploadInput,
  options?: { profile?: AllowedUploadProfile; maxBytes?: number },
): Promise<StorageObject> {
  const uploaded = await uploadFile(input, options);
  try {
    if (existingObjectKey && existingObjectKey !== uploaded.objectKey) {
      await deleteFile(existingObjectKey);
    }
  } catch (error) {
    // Compensating delete of the new object if we cannot remove the old one is optional;
    // keep the new object and log — caller owns DB update.
    console.error("[storage] Failed to delete replaced object", existingObjectKey, error);
  }
  return uploaded;
}

export async function getFileMetadata(objectKey: string) {
  assertR2Configured();
  const head = await getR2Client().send(
    new HeadObjectCommand({
      Bucket: objectBucket(objectKey),
      Key: objectKey,
    }),
  );
  return {
    objectKey,
    mimeType: head.ContentType ?? "application/octet-stream",
    sizeBytes: head.ContentLength ?? 0,
    etag: head.ETag,
    lastModified: head.LastModified ?? null,
    metadata: head.Metadata ?? {},
  };
}

export async function getObjectBuffer(objectKey: string): Promise<{
  body: Buffer;
  mimeType: string;
  sizeBytes: number;
}> {
  assertR2Configured();
  const result = await getR2Client().send(
    new GetObjectCommand({
      Bucket: objectBucket(objectKey),
      Key: objectKey,
    }),
  );
  const bytes = result.Body ? Buffer.from(await result.Body.transformToByteArray()) : Buffer.alloc(0);
  return {
    body: bytes,
    mimeType: result.ContentType ?? "application/octet-stream",
    sizeBytes: result.ContentLength ?? bytes.length,
  };
}

export async function createSignedDownloadUrl(
  objectKey: string,
  options?: { expiresInSeconds?: number; filename?: string },
): Promise<SignedUrlResult> {
  assertR2Configured();
  const expiresIn = options?.expiresInSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
  const command = new GetObjectCommand({
    Bucket: objectBucket(objectKey),
    Key: objectKey,
    ...(options?.filename
      ? {
          ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(options.filename)}`,
        }
      : {}),
  });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn });
  return {
    url,
    objectKey,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
  };
}

export async function createSignedUploadUrl(input: {
  objectKey: string;
  mimeType: string;
  expiresInSeconds?: number;
}): Promise<SignedUrlResult> {
  assertR2Configured();
  const expiresIn = input.expiresInSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
  const command = new PutObjectCommand({
    Bucket: objectBucket(input.objectKey),
    Key: input.objectKey,
    ContentType: input.mimeType,
  });
  const url = await getSignedUrl(getR2Client(), command, { expiresIn });
  return {
    url,
    objectKey: input.objectKey,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
  };
}

export function storageStatus() {
  const config = getR2Config();
  return {
    configured: isR2Configured(config),
    bucket: config.bucketName || null,
    hasPublicBaseUrl: Boolean(config.publicBaseUrl),
    endpointHost: config.endpoint ? new URL(config.endpoint).host : null,
  };
}
