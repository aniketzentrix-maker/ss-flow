import type { DesignGalleryFile } from "@/components/leads/design-files-gallery";
import { extractDesignFileIds } from "@/lib/domain/product-spec-fields";

type DesignFileRow = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
};

function designFileUrl(id: string) {
  return `/api/v1/leads/design-files?id=${encodeURIComponent(id)}`;
}

/**
 * Prefer DB-linked LeadDesignFile rows; fall back to specs.designFiles / designFileIds.
 */
export function designFilesForLeadItem(
  designFiles: DesignFileRow[] | undefined,
  specs: Record<string, unknown>,
): DesignGalleryFile[] {
  if (designFiles && designFiles.length > 0) {
    return designFiles.map((file) => ({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      url: designFileUrl(file.id),
    }));
  }

  const embedded = specs.designFiles;
  if (Array.isArray(embedded)) {
    const fromObjects = embedded.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const record = entry as Record<string, unknown>;
      if (typeof record.id !== "string" || !record.id) return [];
      return [
        {
          id: record.id,
          originalName:
            typeof record.originalName === "string" && record.originalName
              ? record.originalName
              : "Drawing",
          mimeType: typeof record.mimeType === "string" ? record.mimeType : undefined,
          sizeBytes: typeof record.sizeBytes === "number" ? record.sizeBytes : undefined,
          url:
            typeof record.url === "string" && record.url
              ? record.url
              : designFileUrl(record.id),
        } satisfies DesignGalleryFile,
      ];
    });
    if (fromObjects.length > 0) return fromObjects;
  }

  return extractDesignFileIds(specs).map((id) => ({
    id,
    originalName: "Drawing",
    url: designFileUrl(id),
  }));
}
