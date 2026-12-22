import Link from "next/link";
import { prisma } from "@/db";
import { Prisma, type ProductionOrder } from "@prisma/client";
import { catalogStock } from "@/modules/masters/catalog-stock";
import type { Step } from "@/modules/production/lot-schema";
import type { Measures } from "@/lib/inventory/measures";
import { money, when } from "@/lib/format";
import { SimpleTable } from "@/components/ui";
import { PlanForm, ProcessEditor, PickStock, StageForm } from "./process-forms";
import { Input, LotForm, ReasonAction } from "./lot-controls";

async function productsFor(plantId: string) {
  const catalog = await catalogStock([plantId]);
  return catalog.options.map((p) => ({ id: p.id, label: p.name + " · " + p.uom }));
}
async function salesFor(plantId: string) {
  const rows = await prisma.salesOrderItem.findMany({
    where: { order: { plantId, status: { notIn: ["draft", "cancelled", "completed", "deleted"] } } },
    include: { order: { include: { customer: true } }, product: true },
    orderBy: { order: { createdAt: "desc" } },
  });
  return rows
    .filter((r) => r.qtyOrdered.gt(r.qtyDispatched))
    .map((r) => ({
      id: r.id,
      productId: r.productId,
      label: [
        r.order.number,
        r.order.customer.name,
        r.product.name,
        r.qtyOrdered.minus(r.qtyDispatched) + " " + r.uom,
      ].join(" · "),
    }));
}
export async function Planner({ plantId, master = false }: { plantId: string; master?: boolean }) {
  const [products, racks, steps] = await Promise.all([
    productsFor(plantId),
    prisma.storageLocation.findMany({ where: { warehouse: { plantId } }, include: { warehouse: true } }),
    prisma.plantProcess.findMany({ where: { plantId }, orderBy: { code: "asc" } }),
  ]);
  const locations = racks.map((r) => ({
    id: r.id,
    warehouseId: r.warehouseId,
    name: r.name,
    code: r.code,
    active: r.active,
    label: r.warehouse.name + " / " + r.name + (r.active ? "" : " (inactive)"),
  }));
  const processes = steps.map((p) => ({
    ...p,
    rate: p.rate.toString(),
    toleranceKg: p.toleranceKg.toString(),
  }));
  if (master) {
    const warehouses = await prisma.warehouse.findMany({ where: { plantId } });
    return (
      <ProcessEditor
        {...{ products, locations, processes }}
        warehouses={warehouses.map((w) => ({ id: w.id, label: w.name }))}
      />
    );
  }
  const boms = await prisma.bomHeader.findMany({ where: { plantId, active: true } });
  return (
    <PlanForm
      {...{ products, locations, processes }}
      sales={await salesFor(plantId)}
      boms={boms.map((b) => ({
        id: b.id,
        productId: b.productId,
        label: (b.name || "BOM") + " v" + b.version,
      }))}
    />
  );
}

export async function PickPanel({ plantId, mode }: { plantId: string; mode: "issue" | "reserve" }) {
  const issue = mode === "issue";
  const orders = issue
    ? await prisma.productionOrder.findMany({
        where: { plantId, stagePlan: { not: Prisma.DbNull }, status: { in: ["released", "in_progress"] } },
        include: { product: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const balances = await prisma.stockBalance.findMany({
    where: {
      plantId,
      location: { active: true, warehouse: { plantId } },
      batch: {
        plantId,
        qualityStatus: "pass",
        ...(!issue ? { material: { salesAllowed: true } } : {}),
      },
      OR: [{ availableQty: { gt: 0 } }, ...(issue ? [] : [{ finishedQty: { gt: 0 } }])],
    },
    include: { location: { include: { warehouse: true } }, batch: { include: { material: true } } },
  });
  return (
    <PickStock
      mode={mode}
      orders={orders.map((o) => {
        const step = (o.stagePlan as Step[])[0];
        return {
          id: o.id,
          label: [o.number, o.product.name, step.code, step.name].join(" · "),
          operator: o.operator || "",
          step,
        };
      })}
      sales={issue ? [] : await salesFor(plantId)}
      balances={balances
        .filter((b) => !issue || !!(b.measures as Measures).available)
        .map((b) => {
          const r = b.batch,
            location = b.location.warehouse.name + " / " + b.location.name;
          const finished = !issue && b.finishedQty.gt(0);
          const qty = (finished ? b.finishedQty : b.availableQty).toString();
          const kg = (b.measures as Measures)[finished ? "finished" : "available"]?.kg;
          return {
            id: b.id,
            location,
            materialId: r.materialId,
            qty,
            kg,
            uom: b.uom,
            label: [
              location,
              r.material.name,
              r.batchNo,
              r.heatNo,
              r.grade,
              r.finish,
              [r.thickness, r.width, r.length].filter(Boolean).join(" × "),
              qty + " " + b.uom,
              kg && kg + " kg",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        })}
    />
  );
}

export async function OrderStages({
  order,
  canMove,
  canReverse,
}: {
  order: ProductionOrder;
  canMove: boolean;
  canReverse: boolean;
}) {
  const { id: orderId, plantId } = order;
  const plan = order.stagePlan as Step[];
  const [issues, stages, products, bom] = await Promise.all([
    prisma.productionMaterialIssue.findMany({
      where: { plantId, productionOrderId: orderId },
      include: { batch: true, location: true },
      orderBy: { issuedAt: "asc" },
    }),
    prisma.stageReceipt.findMany({ where: { plantId, orderId }, orderBy: { createdAt: "asc" } }),
    productsFor(plantId),
    order.bomHeaderId
      ? prisma.bomHeader.findUnique({
          where: { id: order.bomHeaderId },
          include: { items: { include: { material: true } } },
        })
      : null,
  ]);
  const lots = await prisma.materialBatch.findMany({
    where: { plantId, stageId: { in: stages.map((s) => s.id) } },
    include: { material: true, inspections: true },
  });
  const issued = issues.filter((i) => i.step === 0).reduce((s, i) => s + Number(i.issuedKg), 0);
  const wip = issues.reduce((s, i) => s + Number(i.remainingKg), 0);
  const value =
    lots.filter((l) => l.lotKind !== "intermediate").reduce((s, l) => s + Number(l.lotValue), 0) +
    issues.reduce((s, i) => s + Number(i.remainingCost), 0) +
    lots
      .filter((l) => l.lotKind === "intermediate" && l.qualityStatus !== "pass")
      .reduce((s, l) => s + Number(l.lotValue), 0);
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-4 text-sm leading-7">
        <strong>
          {plan.map((p) => p.code).join(" → ")} · {order.priority} · {order.operator}
        </strong>
        <p>
          Planned input {String(order.inputQty)} kg · Issued {issued} kg · WIP {wip.toFixed(3)} kg
        </p>
        <p>
          Target {String(order.targetQty)} {order.uom} / {String(order.targetKg)} kg · Released{" "}
          {String(order.completedQty)} {order.uom} · {order.targetSpec}
        </p>
        <p>
          Planned {money(order.plannedCost ?? 0)} · WIP and output cost {money(value)} · Due{" "}
          {order.plannedEnd?.toISOString().slice(0, 10)}
        </p>
        <p>{order.remarks}</p>
        {bom && (
          <p>
            Planned BOM v{bom.version} ·{" "}
            {bom.items
              .map(
                (i) =>
                  i.material.name +
                  " × " +
                  i.qtyPer.times(order.targetQty).div(bom.outputQty).toFixed(3) +
                  " " +
                  i.uom,
              )
              .join(", ")}
          </p>
        )}
        {order.salesOrderId && (
          <Link className="text-accent" href={"/sales/" + order.salesOrderId}>
            View sales order
          </Link>
        )}
      </div>
      {canMove && order.status !== "completed" && (
        <Link className="btn-primary" href="/inventory/outward">
          Issue stock
        </Link>
      )}
      <SimpleTable
        columns={[
          "Issue",
          "Date",
          "Stage",
          "Source batch",
          "Operator",
          "Issued",
          "Consumed",
          "Returned",
          "WIP kg",
          "Actions",
        ]}
        rows={issues.map((i) => [
          i.noteNo,
          when(i.issuedAt),
          plan[i.step!].code,
          i.batch?.batchNo,
          i.operator,
          i.quantityIssued + " " + i.uom,
          String(i.quantityConsumed),
          String(i.quantityReturned),
          String(i.remainingKg),
          canMove && i.remainingKg?.gt(0) && (
            <details key={i.id}>
              <summary>Return</summary>
              <LotForm
                button="Return to source"
                command={{ action: "return", orderId, issueId: i.id, reverse: false }}
              >
                <Input name="qty" label={"Unused " + i.uom} required type="qty" />
                <Input name="kg" label="Unused kg" required type="qty" />
                <Input name="reason" label="Reason" required />
              </LotForm>
              {canReverse && (
                <ReasonAction
                  label="Reverse full issue"
                  command={{
                    action: "return",
                    orderId,
                    issueId: i.id,
                    reverse: true,
                    qty: String(i.quantityIssued),
                    kg: String(i.issuedKg),
                  }}
                />
              )}
            </details>
          ),
        ])}
      />
      {plan.map((p, step) => {
        const open = issues.filter((i) => i.step === step && i.remainingKg?.gt(0));
        const receipts = stages.filter((s) => s.step === step);
        return (
          <section className="space-y-3" key={step}>
            <h2 className="font-semibold">
              {step + 1}. {p.name} · {money(p.rate)}/kg
            </h2>
            <SimpleTable
              columns={[
                "Receipt",
                "End",
                "Machine / operator",
                "Input kg",
                "Good kg",
                "Yield",
                "Scrap kg",
                "Loss kg",
                "Processing",
                "Stage cost",
              ]}
              rows={receipts.map((s) => [
                s.number,
                when(s.endedAt),
                s.machine + " / " + s.operator,
                String(s.consumedKg),
                String(s.goodKg),
                s.goodKg.div(s.consumedKg).times(100).toFixed(2) + "%",
                String(s.scrapKg),
                String(s.lossKg),
                money(s.operationCost),
                money(s.materialCost.plus(s.operationCost)),
              ])}
            />
            {open.length > 0 && (
              <details>
                <summary className="cursor-pointer text-accent">Record stage completion</summary>
                <StageForm
                  orderId={orderId}
                  issues={open.map((i) => ({
                    id: i.id,
                    label:
                      i.noteNo +
                      " · " +
                      i.batch?.batchNo +
                      " · " +
                      i.remainingKg +
                      " kg left / " +
                      i.quantityIssued.minus(i.quantityReturned).minus(i.quantityConsumed) +
                      " " +
                      i.uom,
                  }))}
                  products={products.filter((o) => [...p.inputs, ...p.outputs].includes(o.id))}
                  target={
                    plan[step + 1]
                      ? p.outputs.find((v) => plan[step + 1].inputs.includes(v))!
                      : order.productId
                  }
                />
              </details>
            )}
          </section>
        );
      })}
      <SimpleTable
        columns={["Stage", "Batch", "Material", "Kind", "Weight kg", "Cost", "Cost / kg", "QC"]}
        rows={lots.map((l) => [
          stages.find((s) => s.id === l.stageId)?.number,
          <Link key={l.id} href={"/inventory/batches/" + l.id}>
            {l.batchNo}
          </Link>,
          l.material.name,
          l.lotKind,
          String(l.weight),
          money(l.lotValue!),
          money(l.lotValue!.div(l.weight)),
          l.inspections[0] ? (
            <Link key={l.id} href={"/quality/" + l.inspections[0].id}>
              {l.inspections[0].status}
            </Link>
          ) : (
            l.qualityStatus
          ),
        ])}
      />
      {order.status !== "completed" && (
        <ReasonAction command={{ action: "close", orderId }} label="Complete work order" />
      )}
    </div>
  );
}
