"use client";

import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import {
  DesignFilesGallery,
  type DesignGalleryFile,
} from "@/components/leads/design-files-gallery";
import { toast } from "@/components/toast";
import {
  DESIGN_FILE_ACCEPT,
  DESIGN_FILE_FORMAT_HINT,
  DESIGN_FILE_MAX_COUNT,
  isAllowedDesignFile,
} from "@/lib/domain/product-spec-fields";

export type UploadedDesignFile = DesignGalleryFile & {
  sizeBytes?: number;
  mimeType?: string;
};

/**
 * @param removeMode
 * - `api` — DELETE unattached uploads (lead create)
 * - `local` — only drop from UI; caller syncs leadItem links on save (edit item)
 */
export function DesignFilesField({
  files,
  onChange,
  disabled,
  removeMode = "api",
}: {
  files: UploadedDesignFile[];
  onChange: (files: UploadedDesignFile[]) => void;
  disabled?: boolean;
  removeMode?: "api" | "local";
}) {
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const selected = Array.from(fileList);
    if (files.length + selected.length > DESIGN_FILE_MAX_COUNT) {
      toast.error(`You can attach up to ${DESIGN_FILE_MAX_COUNT} design files.`);
      event.target.value = "";
      return;
    }
    for (const f of selected) {
      if (!isAllowedDesignFile({ name: f.name, type: f.type, size: f.size })) {
        toast.error(
          `"${f.name}" is not supported. Upload ${DESIGN_FILE_FORMAT_HINT} up to 10MB.`,
        );
        return;
      }
    }
    setUploading(true);
    try {
      const formData = new FormData();
      selected.forEach((f) => formData.append("files", f));
      const response = await fetch("/api/v1/leads/design-files", {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data?.files)) {
        throw new Error(data.error?.message || "Failed to upload design file");
      }
      onChange([...files, ...(data.data?.files ?? [])]);
      toast.success("Design file uploaded successfully");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const removeFile = async (id: string) => {
    setRemovingId(id);
    try {
      if (removeMode === "api") {
        const response = await fetch(
          `/api/v1/leads/design-files?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          // Attached files can't use the unattached DELETE — drop locally; save unlinks.
          if (response.status !== 404) {
            throw new Error(data?.error?.message || "Failed to remove design file");
          }
        }
      }
      onChange(files.filter((f) => f.id !== id));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove design file");
    } finally {
      setRemovingId(null);
    }
  };

  const canAddMore = files.length < DESIGN_FILE_MAX_COUNT;

  return (
    <div className="space-y-2">
      {files.length === 0 ? (
        <label
          className={`flex min-h-[88px] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-border bg-muted/20 px-3 py-4 text-center transition hover:border-info hover:bg-info/5 ${
            disabled || uploading ? "pointer-events-none opacity-50" : ""
          }`}
        >
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin text-info" />
          ) : (
            <Upload className="h-5 w-5 text-muted" />
          )}
          <span className="text-sm font-medium text-foreground">
            {uploading ? "Uploading…" : "Upload drawing"}
          </span>
          <span className="text-[11px] text-muted">{DESIGN_FILE_FORMAT_HINT}</span>
          <input
            type="file"
            className="hidden"
            multiple
            accept={DESIGN_FILE_ACCEPT}
            onChange={handleUpload}
            disabled={disabled || uploading}
          />
        </label>
      ) : (
        <div className="space-y-2">
          <DesignFilesGallery
            files={files}
            onRemove={(id) => void removeFile(id)}
            removingId={removingId}
            disabled={disabled || uploading}
          />
          {canAddMore ? (
            <label
              className={`inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-info hover:underline ${
                disabled || uploading ? "pointer-events-none opacity-50" : ""
              }`}
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {uploading ? "Uploading…" : "Add another drawing"}
              <input
                type="file"
                className="hidden"
                multiple
                accept={DESIGN_FILE_ACCEPT}
                onChange={handleUpload}
                disabled={disabled || uploading}
              />
            </label>
          ) : null}
        </div>
      )}
    </div>
  );
}
