import { hasPermission } from "@/lib/rbac/authz";
import { requireAnyPermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { deleteFileAssetById, findFileAssetForAccess } from "@/lib/storage/file-asset-repo";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireAnyPermission("lead.manage", "lead.view","purchase.manage","purchase.view","purchase.approve");
    const plantIds = await plantIdsForSession(session);
    const { id } = await context.params;

    const asset = await findFileAssetForAccess(id, plantIds);
    if (!asset || (asset.module==="purchasing"
      ? !asset.plantId || !plantIds.includes(asset.plantId) || !["purchase.manage","purchase.view","purchase.approve"].some(p=>hasPermission(session,p))
      : !hasPermission(session,"lead.manage") && !hasPermission(session,"lead.view"))) throw new AppError(404, "NOT_FOUND", "File not found.");

    return jsonData({
      id: asset.id,
      objectKey: asset.objectKey,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      module: asset.module,
      entityId: asset.entityId,
      purpose: asset.purpose,
      visibility: asset.visibility,
      publicUrl: asset.publicUrl,
      downloadUrl: `/api/v1/storage/download/${asset.id}`,
      createdAt: asset.createdAt.toISOString(),
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const session = await requireAnyPermission("lead.manage");
    const plantIds = await plantIdsForSession(session);
    const { id } = await context.params;

    const deleted = await deleteFileAssetById(id, plantIds);
    if (!deleted) throw new AppError(404, "NOT_FOUND", "File not found.");
    if (deleted.uploadedById && deleted.uploadedById !== session.userId) {
      // Soft policy: allow plant managers with lead.manage to delete plant files.
      // Stricter per-module ACL can be layered later.
    }

    return jsonData({ id: deleted.id, deleted: true });
  } catch (error) {
    return jsonError(error);
  }
}
