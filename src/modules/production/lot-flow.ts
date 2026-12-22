import { catalogBase } from "../masters/catalog-base";
import { Decimal as D } from "@prisma/client/runtime/library";
import type { Prisma, ProductionOrder, MaterialBatch } from "@prisma/client";
import { primaryPlant } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/rbac/authz";
import { normalizeUom } from "@/lib/domain/uom";
import { setLocalPgSchema } from "@/lib/db/pg-schema";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { addDaily, audit, nextNumber, postMovement, runCommand } from "@/lib/inventory/post";
import { allocate } from "@/lib/inventory/measures";
import { refreshPo, lockPurchaseOrder } from "../procurement/goods-receipts";
import { syncSalesLineWhenProductionCompletes } from "../sales/production-sync";
import { lotCommand, type Command, type Step } from "./lot-schema";

type Tx = Prisma.TransactionClient;
type Context = { tx: Tx; session: SessionUser; userId: string; plantId: string };
type Work = ProductionOrder & { plan: Step[] };
type Completion = Extract<Command, { action: "complete" }>;
const zero = new D(0);

function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new AppError(409, "INVALID_STATE", message);
}
function verify(qty: string, kg: string, uom: string) {
  const unit = normalizeUom(uom);
  ensure(unit !== "PCS" || new D(qty).isInteger(), "Use whole pieces.");
  if (unit === "KG" || unit === "MT")
    ensure(new D(qty).times(unit === "MT" ? 1000 : 1).eq(kg), "Quantity must match kg.");
}
async function location({ tx, plantId }: Context, id: string) {
  ensure(
    await tx.storageLocation.findFirst({ where: { id, active: true, warehouse: { plantId } } }),
    "Choose an active plant location.",
  );
}
async function work({ tx, plantId }: Context, id: string): Promise<Work> {
  await tx.$executeRaw`SELECT id FROM production_orders WHERE id=${id}::uuid AND plant_id=${plantId}::uuid FOR UPDATE`;
  const order = await tx.productionOrder.findFirst({ where: { id, plantId } });
  ensure(
    order?.stagePlan && ["released", "in_progress"].includes(order.status),
    "Choose an open process work order.",
  );
  return { ...order, plan: order.stagePlan as Step[] };
}

async function configure(ctx: Context, cmd: Extract<Command, { action: "location" | "process" }>) {
  const { tx, plantId } = ctx;
  if (cmd.action === "location") {
    const { id, warehouseId, code, name, active } = cmd;
    ensure(await tx.warehouse.findFirst({ where: { id: warehouseId, plantId } }), "Warehouse not found.");
    if (id) return tx.storageLocation.update({ where: { id, warehouseId }, data: { code, name, active } });
    return tx.storageLocation.create({ data: { id: uuidv7(), warehouseId, code, name, active } });
  }
  const { id, code, name, active, locationId, successors, rate, toleranceKg } = cmd;
  const ids = new Set([...cmd.inputs, ...cmd.outputs]);
  const existing = await tx.materialMaster.findMany({
    where: { plantId, id: { in: [...ids] } },
    select: { id: true },
  });
  const resolved = new Map(existing.map((m) => [m.id, m.id]));
  for (const selection of ids)
    if (!resolved.has(selection)) resolved.set(selection, (await catalogBase(tx, plantId, selection)).id);
  const inputs = cmd.inputs.map((i) => resolved.get(i)!);
  const outputs = cmd.outputs.map((i) => resolved.get(i)!);
  ensure(code !== "RM", "RM is a warehouse location.");
  await location(ctx, locationId);
  ensure(!active || (inputs.length && outputs.length), "Configure inputs and outputs before activation.");
  const products = [...new Set([...inputs, ...outputs])];
  ensure(
    (await tx.materialMaster.count({ where: { plantId, active: true, id: { in: products } } })) ===
      products.length,
    "Unknown product.",
  );
  ensure(
    (await tx.plantProcess.count({ where: { plantId, id: { in: successors } } })) === successors.length,
    "Unknown next process.",
  );
  const data = { code, name, active, locationId, inputs, outputs, successors, rate, toleranceKg };
  if (id) return tx.plantProcess.update({ where: { id, plantId }, data });
  return tx.plantProcess.create({ data: { id: uuidv7(), plantId, ...data } });
}

async function plan(ctx: Context, c: Extract<Command, { action: "plan" }>) {
  const { tx, userId, plantId } = ctx;
  await location(ctx, c.locationId);
  const product = await tx.materialMaster.findFirst({ where: { id: c.productId, plantId, active: true } });
  ensure(product, "Invalid target product.");
  verify(c.targetQty, c.targetKg, product.uom);
  const processes = await tx.plantProcess.findMany({ where: { plantId, active: true, id: { in: c.route } } });
  const steps = c.route.map((id) => {
    const p = processes.find((row) => row.id === id);
    ensure(p, "Inactive process.");
    return p;
  });
  for (const [i, p] of steps.entries()) {
    const next = steps[i + 1];
    await location(ctx, p.locationId);
    if (next)
      ensure(
        p.successors.includes(next.id) && p.outputs.some((id) => next.inputs.includes(id)),
        "Incompatible process transition.",
      );
    else ensure(p.outputs.includes(product.id), "Last step cannot produce this target.");
  }
  const so = c.salesOrderItemId
    ? await tx.salesOrderItem.findFirst({
        where: {
          id: c.salesOrderItemId,
          productId: product.id,
          order: { plantId, status: { notIn: ["cancelled", "deleted", "completed"] } },
        },
      })
    : null;
  ensure(
    !c.salesOrderItemId || (so && normalizeUom(so.uom) === normalizeUom(product.uom)),
    "Select a matching open sales line.",
  );
  if (c.bomHeaderId)
    ensure(
      await tx.bomHeader.findFirst({
        where: { id: c.bomHeaderId, plantId, productId: c.productId, active: true },
      }),
      "Invalid BOM.",
    );
  return tx.productionOrder.create({
    data: {
      id: uuidv7(),
      number: await nextNumber(tx, plantId, "WO"),
      plantId,
      productId: product.id,
      createdBy: userId,
      locationId: c.locationId,
      inputQty: c.inputQty,
      targetQty: c.targetQty,
      targetKg: c.targetKg,
      uom: product.uom,
      stagePlan: steps.map((p) => ({ ...p, rate: p.rate.toString(), toleranceKg: p.toleranceKg.toString() })),
      plannedCost: c.plannedCost,
      operator: c.operator,
      priority: c.priority,
      plannedEnd: new Date(c.requiredDate),
      remarks: c.remarks,
      targetSpec: c.targetSpec,
      status: "released",
      salesOrderId: so?.orderId,
      salesOrderItemId: so?.id,
      bomHeaderId: c.bomHeaderId,
    },
  });
}

async function issue(
  ctx: Context,
  order: Work,
  step: number,
  batch: MaterialBatch,
  sourceId: string,
  qty: string,
  kg: string,
  uom: string,
  operator: string,
  remarks?: string,
) {
  const { tx, plantId, userId } = ctx;
  const p = order.plan[step];
  ensure(
    p.inputs.includes(batch.materialId) && batch.qualityStatus === "pass",
    "Choose an eligible QC-passed batch.",
  );
  await location(ctx, p.locationId);
  verify(qty, kg, uom);
  const id = uuidv7(),
    noteNo = await nextNumber(tx, plantId, "ISS");
  const move = {
    plantId,
    batchId: batch.id,
    qty,
    weightKg: kg,
    uom,
    performedBy: userId,
    referenceType: "production_issue",
    referenceId: order.id,
    referenceLineId: id,
    reason: noteNo,
  };
  const { movementValue } = await postMovement(tx, {
    ...move,
    type: "transfer_out",
    locationId: sourceId,
    destLocationId: p.locationId,
  });
  ensure(movementValue, "Missing lot valuation. Use a valued receipt or approved output.");
  await postMovement(tx, { ...move, type: "wip_in", locationId: p.locationId, movementValue });
  await tx.productionMaterialIssue.create({
    data: {
      id,
      noteNo,
      plantId,
      productionOrderId: order.id,
      batchId: batch.id,
      materialMasterId: batch.materialId,
      step,
      sourceId,
      locationId: p.locationId,
      issuedBy: userId,
      quantityIssued: qty,
      issuedKg: kg,
      remainingKg: kg,
      remainingCost: movementValue,
      operator,
      remarks,
      uom,
    },
  });
  await tx.productionOrder.update({ where: { id: order.id }, data: { status: "in_progress" } });
  return { id, number: noteNo };
}

async function draw(
  ctx: Context,
  order: Work,
  line: { issueId: string; qty: string; kg: string },
  documentId: string,
  undo?: { reverse: boolean; reason: string },
) {
  const { tx, plantId, userId } = ctx;
  const row = await tx.productionMaterialIssue.findFirst({
    where: { id: line.issueId, plantId, productionOrderId: order.id },
    include: { batch: true },
  });
  ensure(
    row?.batch && row.locationId && row.sourceId && row.remainingKg && row.remainingCost && row.step !== null,
    "Unknown WIP issue.",
  );
  const open = row.quantityIssued.minus(row.quantityConsumed).minus(row.quantityReturned);
  verify(line.qty, line.kg, row.uom);
  const full = open.eq(line.qty);
  ensure(
    open.gte(line.qty) && row.remainingKg.gte(line.kg) && full === row.remainingKg.eq(line.kg),
    "Quantity and kg exceed or strand WIP.",
  );
  if (undo?.reverse) ensure(full && row.quantityIssued.eq(open), "Reverse only an untouched issue.");
  const cost = full
    ? row.remainingCost
    : row.remainingCost.times(line.kg).div(row.remainingKg).toDecimalPlaces(6, D.ROUND_DOWN);
  const movement = {
    plantId,
    batchId: row.batch.id,
    qty: line.qty,
    uom: row.uom,
    weightKg: line.kg,
    movementValue: cost.toFixed(6),
    referenceType: undo ? (undo.reverse ? "issue_reversal" : "unused_return") : "stage",
    referenceId: documentId,
    referenceLineId: row.id,
    performedBy: userId,
    reason: undo?.reason,
  };
  await postMovement(tx, {
    ...movement,
    type: undo ? "wip_out" : "consume",
    locationId: row.locationId,
    destLocationId: undo ? row.sourceId : null,
  });
  if (undo) await postMovement(tx, { ...movement, type: "transfer_in", locationId: row.sourceId });
  await tx.productionMaterialIssue.update({
    where: { id: row.id },
    data: {
      remainingKg: { decrement: line.kg },
      remainingCost: { decrement: cost },
      ...(undo
        ? { quantityReturned: { increment: line.qty } }
        : { quantityConsumed: { increment: line.qty } }),
    },
  });
  return { step: row.step, cost, batch: row.batch, kg: new D(line.kg) };
}

async function complete(ctx: Context, order: Work, c: Completion) {
  const { tx, plantId, userId, session } = ctx;
  const id = uuidv7(),
    number = await nextNumber(tx, plantId, "STG");
  ensure(new Date(c.startedAt) <= new Date(c.endedAt), "Check stage times.");
  ensure(new Set(c.inputs.map((i) => i.issueId)).size === c.inputs.length, "Combine duplicate issue rows.");
  const inputs = [];
  for (const line of c.inputs) inputs.push(await draw(ctx, order, line, id));
  const { step, batch: parent } = inputs[0];
  ensure(
    inputs.every((i) => i.step === step),
    "Use inputs from the same stage.",
  );
  const process = order.plan[step],
    next = order.plan[step + 1];
  const materialCost = inputs.reduce((s, i) => s.plus(i.cost), zero);
  const consumedKg = inputs.reduce((s, i) => s.plus(i.kg), zero);
  const totalKg = (kind?: string) =>
    c.outputs.reduce((s, o) => (!kind || kind === o.kind ? s.plus(o.kg) : s), zero);
  const goodKg = totalKg("good"),
    scrapKg = totalKg("scrap");
  const lossKg = consumedKg.minus(totalKg());
  ensure(lossKg.gte(0) && lossKg.eq(c.lossKg), "Consumed kg must equal all output kg plus declared loss.");
  if (lossKg.gt(process.toleranceKg) || Number(c.extraCost) > 0 || Number(c.scrapValue) > 0) {
    requirePermission(session, "plant.manage");
    ensure(c.reason, "Document authorization for exceptional loss or cost overrides.");
  }
  const operationCost = consumedKg.times(process.rate).plus(c.extraCost).toDecimalPlaces(2);
  const pool = materialCost.plus(operationCost);
  ensure(pool.gte(c.scrapValue) && (scrapKg.gt(0) || Number(c.scrapValue) === 0), "Invalid scrap recovery.");
  const productKg = totalKg().minus(scrapKg);
  const productive = productKg.gt(0)
    ? allocate(
        pool.minus(c.scrapValue),
        c.outputs.map((o) => (o.kind === "scrap" ? zero : new D(o.kg))),
        6,
      )
    : null;
  const scrap = scrapKg.gt(0)
    ? allocate(
        productive ? new D(c.scrapValue) : pool,
        c.outputs.map((o) => (o.kind === "scrap" ? new D(o.kg) : zero)),
        6,
      )
    : null;
  await tx.stageReceipt.create({
    data: {
      id,
      plantId,
      orderId: order.id,
      step,
      number,
      inputs: c.inputs,
      consumedKg,
      goodKg,
      scrapKg,
      lossKg,
      materialCost,
      operationCost,
      reason: c.reason,
      operator: c.operator,
      machine: c.machine,
      startedAt: new Date(c.startedAt),
      endedAt: new Date(c.endedAt),
      createdBy: userId,
    },
  });
  // Reduce remaining parent mass after each child to keep gram-level
  // rounding from attributing more mass to a parent than was consumed.
  const remaining = inputs.map((i) => i.kg);
  for (const [index, o] of c.outputs.entries()) {
    const material = await tx.materialMaster.findFirst({
      where: { id: o.materialId, plantId, active: true },
    });
    ensure(material, "Unknown output product.");
    const good = o.kind === "good",
      waste = o.kind === "scrap",
      remnant = o.kind === "remnant";
    if (good)
      ensure(
        process.outputs.includes(material.id) &&
          (next ? next.inputs.includes(material.id) : material.id === order.productId),
        "Output incompatible with this route or target.",
      );
    else
      ensure(
        process.outputs.includes(material.id) ||
          process.inputs.includes(material.id) ||
          (waste && material.shape === "scrap"),
        "Ineligible by-product.",
      );
    const uom = waste ? "KG" : normalizeUom(material.uom);
    verify(o.qty, o.kg, uom);
    ensure(uom !== "PCS" || !o.pieces || new D(o.qty).eq(o.pieces), "Piece counts must match.");
    const locationId = good ? (next?.locationId ?? order.locationId) : process.locationId;
    await location(ctx, locationId);
    const lotValue = waste ? scrap![index] : productive![index];
    const batchId = uuidv7();
    await tx.materialBatch.create({
      data: {
        id: batchId,
        plantId,
        materialId: material.id,
        batchNo: o.batchNo || (await nextNumber(tx, plantId, "BATCH")),
        lotKind: good ? (next ? "intermediate" : "finished") : o.kind,
        stageId: id,
        locationId,
        lotValue,
        qualityStatus: good || remnant ? "pending" : "rejected",
        weight: o.kg,
        actualWeightKg: o.kg,
        receivedQty: o.qty,
        receivedUom: uom,
        pieces: o.pieces,
        grade: o.grade || parent.grade,
        finish: o.finish || parent.finish,
        thickness: o.thickness || parent.thickness,
        width: o.width,
        length: o.length,
        diameter: o.diameter,
        heatNo: inputs.every((i) => i.batch.heatNo === parent.heatNo) ? parent.heatNo : null,
      },
    });
    const shares = allocate(new D(o.kg), remaining, 3);
    shares.forEach((share, i) => {
      remaining[i] = remaining[i].minus(share);
    });
    await tx.batchLink.createMany({
      data: inputs.map((i, j) => ({
        id: uuidv7(),
        parentBatchId: i.batch.id,
        childBatchId: batchId,
        qty: shares[j],
        uom: "KG",
        linkType: o.kind,
      })),
    });
    await postMovement(tx, {
      plantId,
      batchId,
      locationId,
      uom,
      qty: o.qty,
      weightKg: o.kg,
      movementValue: lotValue.toFixed(6),
      type: good || remnant ? "output" : waste ? "scrap" : "reject_output",
      referenceType: "stage",
      referenceId: id,
      performedBy: userId,
    });
    if (good || remnant)
      await tx.qcInspection.create({ data: { id: uuidv7(), plantId, batchId, kind: "incoming" } });
    if (good && !next)
      await tx.productionOutput.create({
        data: {
          id: uuidv7(),
          plantId,
          productionOrderId: order.id,
          materialMasterId: material.id,
          quantityProduced: o.qty,
        },
      });
  }
  await addDaily(tx, plantId, "0", "0", scrapKg.toString());
  return { id, number };
}

export async function stagePass(
  tx: Tx,
  session: SessionUser,
  batch: MaterialBatch,
  qty: string,
  uom: string,
) {
  if (!batch.stageId || batch.lotKind === "remnant") return;
  const { plantId } = batch;
  const ctx = { tx, session, plantId, userId: session.userId };
  const stage = await tx.stageReceipt.findFirstOrThrow({ where: { id: batch.stageId, plantId } });
  const order = await work(ctx, stage.orderId);
  if (batch.lotKind === "intermediate") {
    await issue(
      ctx,
      order,
      stage.step + 1,
      { ...batch, qualityStatus: "pass" },
      batch.locationId!,
      qty,
      batch.weight.toString(),
      uom,
      stage.operator,
      stage.number,
    );
  } else {
    await tx.productionOrder.update({ where: { id: order.id }, data: { completedQty: { increment: qty } } });
    await addDaily(tx, plantId, "0", batch.weight.toString(), "0");
  }
}

async function execute(ctx: Context, c: Command): Promise<{ id: string; number?: string }> {
  const { tx, plantId, userId, session } = ctx;
  if (c.action === "process" || c.action === "location") {
    const { id } = await configure(ctx, c);
    return { id };
  }
  if (c.action === "plan") {
    const { id, number } = await plan(ctx, c);
    return { id, number };
  }
  if (c.action === "cancelDraft") {
    const row = await tx.goodsReceipt.findFirst({ where: { id: c.receiptId, plantId } });
    ensure(row, "Unknown draft.");
    await lockPurchaseOrder(tx, row.orderId);
    const result = await tx.goodsReceipt.updateMany({
      where: { id: row.id, plantId, status: "draft" },
      data: { status: "cancelled" },
    });
    ensure(result.count === 1, "Only an unposted draft can be cancelled.");
    return { id: row.id };
  }
  if (c.action === "openingValue") {
    await tx.$executeRaw`SELECT id FROM stock_balances WHERE id=${c.balanceId}::uuid AND plant_id=${plantId}::uuid FOR UPDATE`;
    const row = await tx.stockBalance.findFirst({
      where: {
        plantId,
        id: c.balanceId,
        availableQty: c.qty,
        batch: { plantId, qualityStatus: "pass", lotValue: null },
      },
    });
    ensure(
      row && !(row.measures as Record<string, unknown>).available,
      "Only an unvalued available balance can be initialized. Refresh before retrying.",
    );
    verify(c.qty, c.kg, row.uom);
    await tx.stockBalance.update({
      where: { id: row.id },
      data: {
        measures: {
          ...(row.measures as Prisma.InputJsonObject),
          available: { kg: c.kg, cost: c.value },
        },
      },
    });
    return { id: row.id };
  }
  if (c.action === "closeLine") {
    await lockPurchaseOrder(tx, c.orderId);
    const item = await tx.purchaseOrderItem.findFirst({
      where: {
        id: c.itemId,
        orderId: c.orderId,
        closedAt: null,
        order: { plantId, status: { in: ["approved", "sent", "partial"] } },
        pendingQcQty: 0,
        receiptItems: { none: { receipt: { status: "draft" } } },
      },
    });
    ensure(item, "Resolve QC or drafts before closing an open line.");
    await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { closedAt: new Date() } });
    await refreshPo(tx, c.orderId);
    return { id: item.id };
  }
  if (c.action === "dispose" || c.action === "reserve" || c.action === "issue") {
    const b = await tx.stockBalance.findFirst({
      where: {
        plantId,
        id: c.balanceId,
        batch: { plantId },
        location: { active: true, warehouse: { plantId } },
      },
      include: { batch: { include: { material: true } } },
    });
    ensure(b, "Stock not found.");
    if (normalizeUom(b.uom) === "PCS") ensure(new D(c.qty).isInteger(), "Use whole pieces.");
    const id = uuidv7();
    const move = {
      plantId,
      batchId: b.batchId,
      locationId: b.locationId,
      qty: c.qty,
      uom: b.uom,
      performedBy: userId,
    };
    if (c.action === "dispose") {
      await postMovement(tx, {
        ...move,
        type: c.method,
        referenceType: "disposition",
        referenceId: id,
        reason: c.reason,
      });
      return { id };
    }
    if (c.action === "reserve") {
      await tx.$executeRaw`SELECT id FROM sales_order_items WHERE id=${c.salesOrderItemId}::uuid FOR UPDATE`;
      const so = await tx.salesOrderItem.findFirst({
        where: {
          id: c.salesOrderItemId,
          productId: b.batch.materialId,
          order: { plantId, status: { notIn: ["cancelled", "deleted", "completed", "draft"] } },
        },
      });
      ensure(
        so &&
          b.batch.material.salesAllowed &&
          b.batch.qualityStatus === "pass" &&
          normalizeUom(so.uom) === normalizeUom(b.uom),
        "Choose an open matching sales line and QC-passed product.",
      );
      const active = await tx.stockReservation.aggregate({
        where: { salesOrderItemId: so.id, status: "active", batch: { materialId: so.productId } },
        _sum: { qty: true },
      });
      ensure(
        so.qtyOrdered
          .minus(so.qtyDispatched)
          .minus(active._sum.qty ?? 0)
          .gte(c.qty),
        "Reservation exceeds sales demand.",
      );
      await postMovement(tx, {
        ...move,
        type: b.finishedQty.gt(0) ? "reserve_finished" : "reserve",
        referenceType: "sales_order",
        referenceId: so.orderId,
        referenceLineId: so.id,
      });
      await tx.stockReservation.create({
        data: {
          id,
          plantId,
          batchId: b.batchId,
          locationId: b.locationId,
          qty: c.qty,
          uom: b.uom,
          referenceType: "sales_order",
          referenceId: so.orderId,
          salesOrderItemId: so.id,
        },
      });
      return { id };
    }
    const order = await work(ctx, c.orderId);
    ensure(order.plan[0].id === c.processId, "Choose the first process on this order.");
    return issue(ctx, order, 0, b.batch, b.locationId, c.qty, c.kg, b.uom, c.operator, c.remarks);
  }
  const order = await work(ctx, c.orderId);
  if (c.action === "return") {
    if (c.reverse) requirePermission(session, "plant.manage");
    const id = uuidv7();
    await draw(ctx, order, c, id, c);
    return { id };
  }
  if (c.action === "complete") return complete(ctx, order, c);
  const stages = await tx.stageReceipt.findMany({ where: { orderId: order.id }, select: { id: true } });
  ensure(
    !(await tx.productionMaterialIssue.count({
      where: { productionOrderId: order.id, remainingKg: { gt: 0 } },
    })) &&
      !(await tx.materialBatch.count({
        where: { stageId: { in: stages.map((s) => s.id) }, qualityStatus: "pending" },
      })),
    "Clear remaining WIP and QC first.",
  );
  await tx.productionOrder.update({ where: { id: order.id }, data: { status: "completed" } });
  if (order.salesOrderItemId)
    await syncSalesLineWhenProductionCompletes(tx, order.id, order.completedQty.toString(), userId);
  return { id: order.id };
}

export const access = {
  cancelDraft: "purchase.manage",
  openingValue: "plant.manage",
  plan: "production.manage",
  complete: "production.manage",
  close: "production.manage",
  location: "plant.manage",
  process: "plant.manage",
  dispose: "qc.decide",
  issue: "inventory.move",
  return: "inventory.move",
  reserve: "dispatch.manage",
  closeLine: "purchase.approve",
} as const;
export async function postLotCommand(session: SessionUser, input: unknown, key: string | null) {
  const c = lotCommand.parse(input);
  requirePermission(session, access[c.action]);
  const plantId = primaryPlant(session),
    userId = session.userId,
    route = "inventory." + c.action;
  return runCommand({
    serializeRetries: true,
    userId,
    key,
    route,
    txOpts: { timeout: 90000, maxWait: 15000 },
    run: async (tx) => {
      await setLocalPgSchema(tx);
      const result = await execute({ tx, plantId, userId, session }, c);
      await audit(tx, {
        userId,
        action: route,
        resource: c.action,
        resourceId: result.id,
        reason: "reason" in c ? c.reason : undefined,
        payload: { plantId, ...c },
      });
      return result;
    },
  });
}
