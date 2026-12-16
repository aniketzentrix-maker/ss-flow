# Storage architecture (Cloudflare R2)

SS-Flow uses **Cloudflare R2** (S3-compatible) as the centralized object store for uploads. Neon PostgreSQL stores **metadata and object keys only** — never file binaries.

> This app is a manufacturing ERP (SS-Flow), not a hospital HIS. The same centralized R2 pattern applies to every module (leads today; sales/purchasing/inventory next).

## Rules for new features

1. **Must** use `@/lib/storage` (`uploadFile`, `deleteFile`, signed URLs, etc.).
2. **Must not** write new files under `public/uploads`, `.data/`, or other local dirs for product uploads.
3. **Must not** store file bytes in PostgreSQL.
4. **Must not** expose `R2_*` secrets with `NEXT_PUBLIC_` / `EXPO_PUBLIC_`.
5. Sensitive uploads default to **private**. Serve via authenticated APIs or short-lived signed URLs.
6. Public URLs are allowed only for explicitly approved non-sensitive assets (`company` / `masters`).

## Environment

```env
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_PUBLIC_BASE_URL=          # optional, custom domain / public bucket base
R2_REGION=auto
R2_ENDPOINT=                 # optional override
R2_FORCE_PATH_STYLE=true
```

## Object key layout (one bucket)

```
ss-flow/
  leads/{plantOrEntity}/design-files/{uuid}.ext
  sales/{orderId}/documents/{uuid}.ext
  purchasing/{poId}/documents/{uuid}.ext
  inventory/{batchId}/attachments/{uuid}.ext
  production/{orderId}/attachments/{uuid}.ext
  masters/{entityId}/images/{uuid}.ext
  company/{department}/documents/{uuid}.ext
```

Original filenames are **metadata only**, never the object key.

## Library

| File | Role |
|------|------|
| `src/lib/storage/r2-client.ts` | S3 client + env config |
| `src/lib/storage/storage-service.ts` | upload / delete / replace / signed URLs |
| `src/lib/storage/file-validation.ts` | type, size, magic-byte checks |
| `src/lib/storage/upload-config.ts` | key builder, TTLs |
| `src/lib/storage/file-asset-repo.ts` | `FileAsset` DB helpers |

## APIs

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/v1/storage/upload` | Multipart upload → R2 + `FileAsset` |
| POST | `/api/v1/storage/signed-upload` | Presigned PUT URL |
| POST | `/api/v1/storage/register` | Register `FileAsset` after signed PUT |
| GET | `/api/v1/storage/files/:id` | Metadata |
| GET | `/api/v1/storage/download/:id` | Authorized stream (or `?mode=redirect` signed) |
| DELETE | `/api/v1/storage/files/:id` | Delete metadata + R2 object |
| GET | `/api/v1/storage/status` | Configured? (no secrets) |

Lead design drawings continue to use:

- `POST/GET/DELETE /api/v1/leads/design-files`  
  (uploads go to R2 when configured; legacy local files still download)

## Example: upload from a new module

```ts
import { uploadFile } from "@/lib/storage";
import { createFileAssetRecord } from "@/lib/storage/file-asset-repo";

const stored = await uploadFile(
  {
    body: buffer,
    originalName: file.name,
    mimeType: file.type,
    sizeBytes: buffer.length,
    module: "sales",
    entityId: orderId,
    purpose: "documents",
    visibility: "private",
    uploadedById: session.userId,
    plantId,
  },
  { profile: "documents" },
);

await createFileAssetRecord({
  storage: stored,
  module: "sales",
  entityId: orderId,
  purpose: "documents",
  uploadedById: session.userId,
  plantId,
});
```

Frontend should keep linking to **app APIs** (`/api/v1/storage/download/:id` or module-specific routes), not raw R2 URLs, for private files.

## Database

- `file_assets` — centralized registry (`FileAsset` model)
- `lead_design_files.storage_key` — R2 object key (`ss-flow/...`) or legacy local basename

## Legacy migration

Inventory only (no changes):

```bash
node scripts/inventory-local-design-files.mjs
```

Copy → verify → update `storage_key` → archive local files. Do not delete until verified.

## Lead create UI

No frontend change required for design files: the form already posts to `/api/v1/leads/design-files` and displays `/api/v1/leads/design-files?id=...` (auth-gated).
