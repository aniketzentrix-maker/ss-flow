import { hasPermission } from "@/lib/rbac/authz";
import { requireAnyPermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonError } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { findFileAssetForAccess } from "@/lib/storage/file-asset-repo";
import { createSignedDownloadUrl, getObjectBuffer } from "@/lib/storage/storage-service";

export const runtime = "nodejs";

/**
 * Authorized download for private R2 objects.
 * Default: stream through the API (no permanent public URL).
 * ?mode=redirect → short-lived signed R2 URL redirect.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireAnyPermission("lead.manage", "lead.view","purchase.manage","purchase.view","purchase.approve");
    const plantIds = await plantIdsForSession(session);
    const { id } = await context.params;
    const mode = new URL(request.url).searchParams.get("mode");

    const asset = await findFileAssetForAccess(id, plantIds);
    if (!asset || (asset.module==="purchasing"
      ? !asset.plantId || !plantIds.includes(asset.plantId) || !["purchase.manage","purchase.view","purchase.approve"].some(p=>hasPermission(session,p))
      : !hasPermission(session,"lead.manage") && !hasPermission(session,"lead.view"))) throw new AppError(404, "NOT_FOUND", "File not found.");

    if (asset.visibility === "public" && asset.publicUrl) {
      return Response.redirect(asset.publicUrl, 302);
    }

    if (mode === "redirect") {
      const signed = await createSignedDownloadUrl(asset.objectKey, {
        filename: asset.originalName,
        expiresInSeconds: 5 * 60,
      });
      return Response.redirect(signed.url, 302);
    }

    const object = await getObjectBuffer(asset.objectKey);
    const filename = encodeURIComponent(asset.originalName);
    return new Response(new Uint8Array(object.body), {
      headers: {
        "Content-Type": asset.mimeType || object.mimeType,
        "Content-Length": String(object.body.length),
        "Content-Disposition": `inline; filename*=UTF-8''${filename}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
