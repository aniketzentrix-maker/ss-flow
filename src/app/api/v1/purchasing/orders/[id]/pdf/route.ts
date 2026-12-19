import { z } from "zod";
import { prisma } from "@/db";
import { requirePermission, plantIdsForSession } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { audit } from "@/lib/inventory/post";
import { sendEmail } from "@/lib/mail/send-email";
import { purchasePdf } from "@/modules/procurement/order-pdf";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const emailSchema = z.object({
  email: z.string().trim().email().max(254),
  message: z.string().trim().min(1).max(2000),
});

async function documentFor(request: Request, context: Context) {
  const session = await requirePermission("purchase.manage");
  const { id } = await context.params;
  const order = await prisma.purchaseOrder.findFirst({
    where: { id, plantId: { in: await plantIdsForSession(session) }, status: { not: "deleted" } },
    include: { supplier: true, plant: true, items: { orderBy: { id: "asc" } } },
  });
  if (!order) throw new AppError(404, "NOT_FOUND", "Purchase order not found.");
  if (order.status === "cancelled") throw new AppError(409, "INVALID_STATE", "This order is cancelled.");
  if (new URL(request.url).searchParams.get("version") !== order.updatedAt.toISOString()) {
    throw new AppError(409, "INVALID_STATE", "Order changed. Refresh before sharing the PDF.");
  }
  const filename = order.number.replace(/[^a-zA-Z0-9_-]/g, "-") + ".pdf";
  return { session, order, filename, content: await purchasePdf(order) };
}

export async function GET(request: Request, context: Context) {
  try {
    const { content, filename } = await documentFor(request, context);
    return new Response(new Uint8Array(content), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="' + filename + '"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const body = await readJson(request, emailSchema);
    const { session, order, content, filename } = await documentFor(request, context);
    const review = ["draft", "pending_approval"].includes(order.status);
    const result = await sendEmail({
      to: body.email,
      subject: (review ? "For review - " : "") + "Purchase order " + order.number + " - " + order.plant.name,
      text: body.message,
      attachments: [{ filename, content, contentType: "application/pdf" }],
    }).catch(() => {
      throw new AppError(502, "EMAIL_FAILED", "Could not send the PDF. Check the email address and SMTP configuration.");
    });
    const logOnly = result.messageId === "log-only";
    await audit(prisma, {
      userId: session.userId, resource: "purchase_order", resourceId: order.id,
      action: logOnly ? "purchase.email.simulated" : "purchase.email.sent",
      payload: { messageId: result.messageId, recipient: body.email, version: order.updatedAt.toISOString() },
    }).catch(error => console.error("PO email audit failed", order.id, error));
    return jsonData({ logOnly });
  } catch (error) {
    return jsonError(error);
  }
}
