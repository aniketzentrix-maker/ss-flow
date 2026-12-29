"use client";

import { useEffect, useState } from "react";
import { FileText, X } from "lucide-react";

export type DesignGalleryFile = {
  id: string;
  originalName: string;
  sizeBytes?: number;
  mimeType?: string;
  url: string;
};

function isPreviewableImage(file: DesignGalleryFile) {
  const mime = (file.mimeType || "").toLowerCase();
  if (mime.startsWith("image/") && !mime.includes("vnd.dxf") && !mime.includes("x-dwg")) {
    return true;
  }
  return /\.(png|jpe?g|webp|gif)$/i.test(file.originalName);
}

export function DesignFilesGallery({
  files,
  largePreview = false,
  onRemove,
  removingId,
  disabled,
  emptyLabel = "No drawings attached",
}: {
  files: DesignGalleryFile[];
  largePreview?: boolean;
  /** When set, hover shows a red × to remove. */
  onRemove?: (id: string) => void;
  removingId?: string | null;
  disabled?: boolean;
  emptyLabel?: string;
}) {
  const [brokenIds, setBrokenIds] = useState<string[]>([]);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  const lightboxFile = lightboxId
    ? files.find((file) => file.id === lightboxId) ?? null
    : null;

  useEffect(() => {
    if (!lightboxId) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setLightboxId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxId]);

  if (files.length === 0) {
    return <p className="text-xs text-muted">{emptyLabel}</p>;
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {files.map((file) => {
          const showImage =
            isPreviewableImage(file) && !brokenIds.includes(file.id);
          const busy = removingId === file.id;
          return (
            <div
              key={file.id}
              className={`group relative overflow-hidden rounded-[10px] border border-border bg-muted/30 ${
                largePreview && showImage ? "h-64 w-full max-w-md sm:h-80" : "h-20 w-20 shrink-0"
              }`}
            >
              <button
                type="button"
                className="absolute inset-0 block h-full w-full"
                onClick={() => setLightboxId(file.id)}
                title={file.originalName}
              >
                {showImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={file.url}
                    alt={file.originalName}
                    className={largePreview ? "h-full w-full object-contain" : "h-full w-full object-cover"}
                    onError={() =>
                      setBrokenIds((prev) =>
                        prev.includes(file.id) ? prev : [...prev, file.id],
                      )
                    }
                  />
                ) : (
                  <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center">
                    <FileText className="h-5 w-5 text-muted" />
                    <span className="line-clamp-2 text-[9px] leading-tight text-muted">
                      {file.originalName}
                    </span>
                  </span>
                )}
              </button>

              {onRemove && !disabled ? (
                <button
                  type="button"
                  aria-label={`Remove ${file.originalName}`}
                  title="Remove"
                  disabled={busy}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onRemove(file.id);
                  }}
                  className="absolute right-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-white opacity-0 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-60"
                >
                  <X className="h-3 w-3" strokeWidth={2.5} />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {lightboxFile ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxFile.originalName}
          onClick={() => setLightboxId(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-[16px] bg-card shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {lightboxFile.originalName}
                </p>
                {lightboxFile.sizeBytes != null ? (
                  <p className="text-[11px] text-muted">
                    {(lightboxFile.sizeBytes / 1024).toFixed(0)} KB
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                className="rounded-full border border-border p-1.5 text-muted hover:bg-muted/40 hover:text-foreground"
                onClick={() => setLightboxId(null)}
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-[calc(90vh-4rem)] items-center justify-center bg-[#f4f4f5] p-3">
              {isPreviewableImage(lightboxFile) && !brokenIds.includes(lightboxFile.id) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={lightboxFile.url}
                  alt={lightboxFile.originalName}
                  className="max-h-[calc(90vh-5rem)] max-w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-16 text-sm text-muted">
                  <FileText className="h-8 w-8" />
                  <a
                    href={lightboxFile.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-info underline"
                  >
                    Open file
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
