import { AppError } from "@/lib/errors";
import { DEFAULT_MAX_UPLOAD_BYTES } from "@/lib/storage/upload-config";

export type AllowedUploadProfile = "images" | "documents" | "design-files" | "general";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/webp",
  "image/gif",
]);

const DOCUMENT_EXTENSIONS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "txt"]);
const DOCUMENT_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
]);

const DESIGN_EXTENSIONS = new Set(["png", "jpg", "jpeg", "dxf", "dwg"]);
const DESIGN_MIME = new Set([
  ...IMAGE_MIME,
  "image/vnd.dxf",
  "image/x-dwg",
  "application/dxf",
  "application/x-dxf",
  "application/acad",
  "application/x-acad",
  "application/autocad_dwg",
  "application/x-autocad",
]);

function isPng(buf: Buffer) {
  return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}
function isJpeg(buf: Buffer) {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}
function isGif(buf: Buffer) {
  return buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "GIF8";
}
function isWebp(buf: Buffer) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  );
}
function isPdf(buf: Buffer) {
  return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
}
function isPeExecutable(buf: Buffer) {
  return buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a;
}
function isElfExecutable(buf: Buffer) {
  return buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46;
}

export function fileExtension(name: string): string {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts.at(-1)! : "";
}

function profileSets(profile: AllowedUploadProfile) {
  switch (profile) {
    case "images":
      return { extensions: IMAGE_EXTENSIONS, mimes: IMAGE_MIME };
    case "documents":
      return { extensions: DOCUMENT_EXTENSIONS, mimes: DOCUMENT_MIME };
    case "design-files":
      return { extensions: DESIGN_EXTENSIONS, mimes: DESIGN_MIME };
    default:
      return {
        extensions: new Set([...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS, ...DESIGN_EXTENSIONS]),
        mimes: new Set([...IMAGE_MIME, ...DOCUMENT_MIME, ...DESIGN_MIME]),
      };
  }
}

export function assertSafeUpload(input: {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  body?: Buffer | Uint8Array;
  profile?: AllowedUploadProfile;
  maxBytes?: number;
}): void {
  const profile = input.profile ?? "general";
  const maxBytes = input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const ext = fileExtension(input.originalName);
  const { extensions, mimes } = profileSets(profile);
  const mime = (input.mimeType || "").trim().toLowerCase();

  if (!ext || !extensions.has(ext)) {
    throw new AppError(400, "VALIDATION", `File type ".${ext || "?"}" is not allowed.`);
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > maxBytes) {
    throw new AppError(
      400,
      "VALIDATION",
      `File must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    );
  }

  if (mime && mime !== "application/octet-stream" && !mimes.has(mime)) {
    const cadOk = (ext === "dxf" || ext === "dwg") && mime.startsWith("application/");
    const imageOk = IMAGE_EXTENSIONS.has(ext) && mime.startsWith("image/");
    if (!cadOk && !imageOk) {
      throw new AppError(400, "VALIDATION", `MIME type "${mime}" is not allowed.`);
    }
  }

  if (input.body) {
    const buf = Buffer.isBuffer(input.body) ? input.body : Buffer.from(input.body);
    if (isPeExecutable(buf) || isElfExecutable(buf)) {
      throw new AppError(400, "VALIDATION", "Executable files are not allowed.");
    }

    if (ext === "png" && !isPng(buf)) {
      throw new AppError(400, "VALIDATION", "File content does not match PNG.");
    }
    if ((ext === "jpg" || ext === "jpeg") && !isJpeg(buf)) {
      throw new AppError(400, "VALIDATION", "File content does not match JPEG.");
    }
    if (ext === "gif" && !isGif(buf)) {
      throw new AppError(400, "VALIDATION", "File content does not match GIF.");
    }
    if (ext === "webp" && !isWebp(buf)) {
      throw new AppError(400, "VALIDATION", "File content does not match WEBP.");
    }
    if (ext === "pdf" && !isPdf(buf)) {
      throw new AppError(400, "VALIDATION", "File content does not match PDF.");
    }
  }
}

export function sanitizeOriginalFilename(name: string): string {
  return name
    .split(/[/\\]/)
    .pop()!
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 180);
}
