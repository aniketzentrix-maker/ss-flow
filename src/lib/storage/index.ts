export {
  getR2Client,
  getR2Config,
  isR2Configured,
  assertR2Configured,
} from "@/lib/storage/r2-client";

export {
  uploadFile,
  deleteFile,
  replaceFile,
  getFileMetadata,
  getObjectBuffer,
  getPublicUrl,
  createSignedDownloadUrl,
  createSignedUploadUrl,
  storageStatus,
} from "@/lib/storage/storage-service";

export {
  buildObjectKey,
  isR2ObjectKey,
  STORAGE_ROOT_PREFIX,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  DEFAULT_MAX_UPLOAD_BYTES,
} from "@/lib/storage/upload-config";

export {
  assertSafeUpload,
  fileExtension,
  sanitizeOriginalFilename,
  type AllowedUploadProfile,
} from "@/lib/storage/file-validation";

export type {
  StorageModule,
  StorageVisibility,
  StorageUploadInput,
  StorageObject,
  SignedUrlResult,
  StorageFileAssetRecord,
} from "@/lib/storage/storage-types";
