import { prisma } from "@/db";
import { requireUser } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError } from "@/lib/api";
import { when } from "@/lib/format";

export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    const takeRaw = Number(new URL(request.url).searchParams.get("take") ?? "8");
    const take = Number.isFinite(takeRaw) ? Math.min(Math.max(Math.trunc(takeRaw), 1), 30) : 8;

    const [unread, rows] = await Promise.all([
      prisma.notification.count({ where: { userId: session.userId, readAt: null } }),
      prisma.notification.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take,
        select: {
          id: true,
          title: true,
          body: true,
          href: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    return jsonData({
      unread,
      notes: rows.map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        href: row.href,
        unread: !row.readAt,
        when: when(row.createdAt),
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
