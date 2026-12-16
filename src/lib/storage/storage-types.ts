/** Centralized object-storage types (Cloudflare R2 / S3-compatible). */

export type StorageVisibility = "private" | "public";

/** Logical modules that may own uploaded objects. */
export type StorageModule =
  | "leads"
  | "sales"
  | "purchasing"
  | "inventory"
  | "production"
  | "masters"
  | "users"
  | "company"
  | "general";

export type StorageUploadInput = {
  /** Raw file bytes. */
  body: Buffer | Uint8Array;
  /** Original client filename (stored as metadata only — never used as object key). */
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  module: StorageModule;
  /** Optional entity id (leadId, orderId, …) for key prefixing. */
  entityId?: string | null;
  /** Subfolder within the module, e.g. "design-files", "images". */
  purpose?: string;
  visibility?: StorageVisibility;
  /** Extra S3/R2 metadata (ASCII keys/values). */
  metadata?: Record<string, string>;
  uploadedById?: string | null;
  plantId?: string | null;
};

export type StorageObject = {
  objectKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  visibility: StorageVisibility;
  /** Public URL when visibility=public and R2_PUBLIC_BASE_URL is set; otherwise null. */
  publicUrl: string | null;
  etag?: string;
};

export type SignedUrlResult = {
  url: string;
  expiresAt: Date;
  objectKey: string;
};

export type StorageFileAssetRecord = {
  id: string;
  objectKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  publicUrl: string | null;
  module: string;
  entityId: string | null;
  purpose: string | null;
  visibility: string;
  uploadedById: string | null;
  plantId: string | null;
  createdAt: Date;
  updatedAt: Date;
};
