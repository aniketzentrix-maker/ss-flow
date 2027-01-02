import { NextResponse } from "next/server";
import { runRecurringInvoiceJob } from "@/modules/inventory-commercial/recurring-job";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Recurring invoice automation is not configured." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ data: await runRecurringInvoiceJob() });
}
