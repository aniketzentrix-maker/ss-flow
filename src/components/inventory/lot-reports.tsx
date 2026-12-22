import Link from "next/link";
import { prisma } from "@/db";
import { SimpleTable, controlClass } from "@/components/ui";
import { ListingPagination } from "@/components/listing-pagination";
import { listPage } from "@/lib/listing";
import type { Step } from "@/modules/production/lot-schema";
import type { Measures } from "@/lib/inventory/measures";
import { money, when } from "@/lib/format";

export async function StockTotals({ plantId }: { plantId: string }) {
  const [totals, issues] = await Promise.all([
    prisma.stockBalance.groupBy({
      by: ["uom"],
      where: { plantId },
      _sum: {
        availableQty: true,
        reservedQty: true,
        qcHoldQty: true,
        rejectedQty: true,
        wipQty: true,
        finishedQty: true,
        scrapQty: true,
        inTransitQty: true,
      },
    }),
    prisma.productionMaterialIssue.findMany({
      where: { plantId, remainingKg: { gt: 0 } },
      select: { remainingKg: true, step: true, productionOrder: { select: { stagePlan: true } } },
    }),
  ]);
  const departments = new Map<string, number>();
  for (const i of issues) {
    const code = (i.productionOrder.stagePlan as Step[])[i.step!].code;
    departments.set(code, (departments.get(code) || 0) + Number(i.remainingKg));
  }
  return (
    <section className="space-y-3">
      <SimpleTable
        emptyTitle="No inventory yet"
        columns={[
          "Unit",
          "Available",
          "Reserved",
          "QC hold",
          "Rejected",
          "WIP",
          "Finished",
          "Scrap",
          "In transit",
        ]}
        rows={totals.map(({ uom, _sum: s }) => [
          uom,
          ...[
            s.availableQty,
            s.reservedQty,
            s.qcHoldQty,
            s.rejectedQty,
            s.wipQty,
            s.finishedQty,
            s.scrapQty,
            s.inTransitQty,
          ].map(String),
        ])}
      />
      <div className="flex flex-wrap gap-3">
        {[...departments].map(([code, kg]) => (
          <span className="rounded-lg border border-border bg-card p-3 text-sm" key={code}>
            {code} · {kg.toFixed(3)} kg WIP
          </span>
        ))}
      </div>
    </section>
  );
}

export async function LotReports({
  plantId,
  params,
  pricing,
  costing,
}: {
  plantId: string;
  params: { view?: string; q?: string; page?: string };
  pricing: boolean;
  costing: boolean;
}) {
  const tabs = ["Batches", "WIP", ...(costing ? ["Yield", "Costing"] : []), ...(pricing ? ["Variance"] : [])];
  const view = tabs.find((t) => t === params.view) ?? tabs[0];
  const q = params.q?.trim().slice(0, 80) || "",
    search = { contains: q, mode: "insensitive" as const };
  const page = listPage(params.page),
    take = 25,
    skip = (page - 1) * take,
    path = "/inventory/lots";
  let columns: string[], rows: React.ReactNode[][], total: number;
  if (view === "WIP") {
    const today = new Date().getTime();
    const where = {
      plantId,
      remainingKg: { gt: 0 },
      OR: [
        { productionOrder: { number: search } },
        { batch: { batchNo: search } },
        { location: { name: search } },
      ],
    };
    const issues = await prisma.productionMaterialIssue.findMany({
      where,
      take,
      skip,
      orderBy: { issuedAt: "asc" },
      include: { batch: true, location: true, productionOrder: true },
    });
    total = await prisma.productionMaterialIssue.count({ where });
    columns = ["Issue", "Work order", "Process", "Location", "Batch", "Issued kg", "WIP kg", "Days open"];
    rows = issues.map((i) => [
      i.noteNo,
      <Link key={i.id} href={"/production/" + i.productionOrderId}>
        {i.productionOrder.number}
      </Link>,
      (i.productionOrder.stagePlan as Step[])[i.step!].code,
      i.location?.name,
      i.batch?.batchNo,
      String(i.issuedKg),
      String(i.remainingKg),
      Math.floor((today - i.issuedAt.getTime()) / 86400000),
    ]);
  } else if (view === "Yield") {
    const where = { plantId, OR: [{ number: search }, { machine: search }, { operator: search }] };
    const stages = await prisma.stageReceipt.findMany({ where, take, skip, orderBy: { createdAt: "desc" } });
    total = await prisma.stageReceipt.count({ where });
    columns = [
      "Stage receipt",
      "Completed",
      "Machine",
      "Operator",
      "Input kg",
      "Good kg",
      "Yield",
      "Scrap kg",
      "Loss kg",
      "Stage cost",
    ];
    rows = stages.map((s) => [
      <Link key={s.id} href={"/production/" + s.orderId}>
        {s.number}
      </Link>,
      when(s.endedAt),
      s.machine,
      s.operator,
      String(s.consumedKg),
      String(s.goodKg),
      s.goodKg.div(s.consumedKg).times(100).toFixed(2) + "%",
      String(s.scrapKg),
      String(s.lossKg),
      money(s.materialCost.plus(s.operationCost)),
    ]);
  } else if (view === "Variance") {
    const where = {
      receipt: {
        plantId,
        status: "posted",
        OR: [{ number: search }, { invoiceNo: search }, { order: { supplier: { name: search } } }],
      },
      invoiceRate: { not: null },
    };
    const items = await prisma.goodsReceiptItem.findMany({
      where,
      include: { receipt: true, orderItem: true },
      orderBy: { receipt: { receivedAt: "desc" } },
      take,
      skip,
    });
    total = await prisma.goodsReceiptItem.count({ where });
    columns = ["GRN", "Invoice", "PO rate", "Invoice rate", "Variance / unit", "Tax", "Charges", "Landed"];
    rows = items.map((i) => [
      <Link key={i.id} href={"/receipts/" + i.receiptId}>
        {i.receipt.number}
      </Link>,
      i.receipt.invoiceNo,
      money(i.orderItem.rate),
      money(i.invoiceRate!),
      money(i.invoiceRate!.minus(i.orderItem.rate)),
      money(i.taxAmount!),
      money(i.allocatedCharges!),
      money(i.landedValue!),
    ]);
  } else {
    const where = {
      plantId,
      batch: { lotKind: view === "Costing" ? "finished" : undefined },
      OR: [
        { batch: { batchNo: search } },
        { batch: { finish: search } },
        { batch: { grade: search } },
        { batch: { material: { name: search } } },
        { location: { name: search } },
        { location: { warehouse: { name: search } } },
        ...(/^\d+(\.\d+)?$/.test(q) ? [{ batch: { thickness: q } }] : []),
      ],
    };
    const balances = await prisma.stockBalance.findMany({
      where,
      take,
      skip,
      orderBy: { updatedAt: "desc" },
      include: { batch: { include: { material: true } }, location: { include: { warehouse: true } } },
    });
    total = await prisma.stockBalance.count({ where });
    columns = [
      "Batch",
      "Product",
      "Grade",
      "Finish",
      "Thickness",
      "Warehouse / rack",
      "Unit",
      "Available",
      "Reserved",
      "QC",
      "Rejected",
      "WIP",
      "Finished",
      "Scrap",
      ...(view === "Costing" ? ["Original cost", "Cost / kg", "Finished value"] : []),
    ];
    rows = balances.map((b) => {
      const l = b.batch;
      return [
        <Link key={b.id} href={"/inventory/batches/" + l.id}>
          {l.batchNo}
        </Link>,
        l.material.name,
        l.grade,
        l.finish,
        l.thickness?.toString(),
        b.location.warehouse.name + " / " + b.location.name,
        b.uom,
        ...[
          b.availableQty,
          b.reservedQty,
          b.qcHoldQty,
          b.rejectedQty,
          b.wipQty,
          b.finishedQty,
          b.scrapQty,
        ].map(String),
        ...(view === "Costing"
          ? [
              money(l.lotValue!),
              money(l.lotValue!.div(l.weight)),
              money((b.measures as Measures).finished?.cost ?? 0),
            ]
          : []),
      ];
    });
  }
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-4">
        {tabs.map((t) => (
          <Link className={t === view ? "font-bold" : "text-accent"} key={t} href={path + "?view=" + t}>
            {t}
          </Link>
        ))}
      </nav>
      <form className="flex gap-3">
        <input name="view" type="hidden" value={view} />
        <input
          className={controlClass}
          name="q"
          type="search"
          defaultValue={q}
          placeholder={
            view === "WIP"
              ? "Order, batch or location"
              : view === "Variance"
                ? "Invoice, GRN or supplier"
                : view === "Yield"
                  ? "Receipt, operator or machine"
                  : "Grade, finish, thickness, material, batch or warehouse"
          }
        />
        <button className="btn-primary">Filter</button>
      </form>
      <SimpleTable columns={columns} rows={rows} emptyTitle="No matching records" />
      <ListingPagination {...{ path, total, page, filters: { q, view } }} pageSize={take} />
    </div>
  );
}
