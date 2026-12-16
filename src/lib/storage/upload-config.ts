import type { StorageModule, StorageVisibility } from "@/lib/storage/storage-types";

/** Root prefix inside the single R2 bucket (logical namespaces, not separate buckets). */
export const STORAGE_ROOT_PREFIX = "ss-flow";

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 15 * 60; // 15 minutes
export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_UPLOAD_COUNT = 10;

/** Modules where uploads default to private (authorized download only). */
export const PRIVATE_BY_DEFAULT_MODULES: ReadonlySet<StorageModule> = new Set([
  "leads",
  "sales",
  "purchasing",
  "inventory",
  "production",
  "users",
]);

export function defaultVisibilityForModule(module: StorageModule): StorageVisibility {
  return PRIVATE_BY_DEFAULT_MODULES.has(module) ? "private" : "private";
}

/**
 * Build a unique object key.
 * Example: ss-flow/leads/{plantOrEntity}/design-files/{uuid}.png
 */
export function buildObjectKey(input: {
  module: StorageModule;
  entityId?: string | null;
  plantId?: string | null;
  purpose?: string;
  fileId: string;
  extension: string;
}): string {
  const purpose = sanitizePathSegment(input.purpose || "files");
  const scope =
    sanitizePathSegment(input.entityId) ||
    sanitizePathSegment(input.plantId) ||
    "unscoped";
  const ext = input.extension.replace(/^\./, "").toLowerCase() || "bin";
  return `${STORAGE_ROOT_PREFIX}/${input.module}/${scope}/${purpose}/${input.fileId}.${ext}`;
}

export function sanitizePathSegment(value: string | null | undefined): string {
  if (!value?.trim()) return "";
  return value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** True when storageKey is an R2 object key (vs legacy local basename). */
export function isR2ObjectKey(storageKey: string): boolean {
  return storageKey.startsWith(`${STORAGE_ROOT_PREFIX}/`);
}
