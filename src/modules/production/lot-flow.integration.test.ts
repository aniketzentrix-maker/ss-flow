import { purchasePdf } from "../procurement/order-pdf";
import { sendEmail } from "@/lib/mail/send-email";
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/db";
import { uuidv7 as key } from "@/lib/ids";
import { decideInspection, dispatchGoods } from "@/lib/commands";
import { createPurchaseOrder } from "../procurement/purchase-orders";
import { receiveAndPostGoods, postGoodsReceipt } from "../procurement/goods-receipts";
import { loadProcurementFixture, testSession } from "../procurement/integration-fixtures";
import { postLotCommand } from "./lot-flow";

// Retains traceable fixtures for inspection on the disposable test database.
test(
  "lot costing, partial QC, trading, production and concurrent allocation",
  {
    skip: process.env.LOT_INTEGRATION !== "1",
  },
  async (t) => {
    assert.match(process.env.DATABASE_URL || "", /^postgresql:\/\/flowtest@127\.0\.0\.1:55842\/postgres\?/);
    const { plantId, userId, materialId, supplierId, locationId } = await loadProcurementFixture(key());
    const session = testSession(plantId, userId);
    session.permissions.add("qc.decide");
    session.permissions.add("dispatch.manage");
    const post = (c: unknown) => postLotCommand(session, c, key());
    async function po(qty: string) {
      const order = await createPurchaseOrder(
        session,
        { plantId, supplierId, submit: true, lines: [{ materialId, qty, rate: "50" }] },
        key(),
      );
      const item = await prisma.purchaseOrderItem.findFirstOrThrow({ where: { orderId: order.id } });
      return { orderId: order.id, orderItemId: item.id };
    }
    const balance = (batchId: string, loc = locationId) =>
      prisma.stockBalance.findUniqueOrThrow({ where: { batchId_locationId: { batchId, locationId: loc } } });
    async function inspect(batchId: string, decision: "pass" | "fail" = "pass") {
      const qc = await prisma.qcInspection.findFirstOrThrow({ where: { batchId, status: "pending" } });
      await decideInspection(session, qc.id, { decision, remarks: "test" }, key());
    }
    await t.test(
      "pending QC blocks over-delivery, failure allows replacement, approval protects price",
      async () => {
        const { orderId, orderItemId } = await po("10");
        const r = await receiveAndPostGoods(
          session,
          {
            orderId,
            locationId,
            post: false,
            freight: "1",
            approvalReason: "Review",
            lines: [
              { orderItemId, qty: "7", pendingQty: "2", invoiceRate: "52" },
              { orderItemId, qty: "3" },
            ],
          },
          key(),
        );
        const buyer = { ...session, roles: new Set<string>(), permissions: new Set(["purchase.manage"]) };
        await assert.rejects(postGoodsReceipt(buyer, r.id, key()), /access/);
        await postGoodsReceipt(session, r.id, key());
        const items = await prisma.goodsReceiptItem.findMany({
          where: { receiptId: r.id },
          orderBy: { deliveredQty: "desc" },
        });
        assert.deepEqual(
          items.map((i) => i.allocatedCharges?.toNumber()),
          [0.7, 0.3],
        );
        assert.equal((await balance(items[0].batchId!)).qcHoldQty.toNumber(), 2);
        const replacement = { orderId, locationId, lines: [{ orderItemId, qty: "2" }] };
        await assert.rejects(receiveAndPostGoods(session, replacement, key()));
        await inspect(items[0].batchId!, "fail");
        await receiveAndPostGoods(session, replacement, key());
        const item = await prisma.purchaseOrderItem.findUniqueOrThrow({
          where: { id: orderItemId },
          include: { order: true },
        });
        assert.equal(item.order.status, "received");
        assert.equal(item.rate.toNumber(), 50);
        assert.equal(item.rejectedQty.toNumber(), 2);
        await post({
          action: "dispose",
          method: "supplier_return",
          balanceId: (await balance(items[0].batchId!)).id,
          qty: "2",
          reason: "Damaged",
        });
      },
    );
    await t.test("explicit excess policy, draft cancellation, pending pass and invalid weights", async () => {
      const { orderItemId, orderId } = await po("100");
      const grn = { orderId, locationId, lines: [{ orderItemId, qty: "100", pendingQty: "100" }] };
      await assert.rejects(
        receiveAndPostGoods(
          session,
          { ...grn, lines: [{ orderItemId, qty: "100", actualWeight: "101" }] },
          key(),
        ),
      );
      const draft = await receiveAndPostGoods(session, { ...grn, post: false }, key());
      await post({ action: "cancelDraft", receiptId: draft.id, reason: "Correction" });
      const posted = await receiveAndPostGoods(session, grn, key());
      const line = await prisma.goodsReceiptItem.findFirstOrThrow({ where: { receiptId: posted.id } });
      await inspect(line.batchId!);
      assert.equal((await balance(line.batchId!)).availableQty.toNumber(), 100);
      assert.equal(
        (await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
        "received",
      );
      const extra = await po("100");
      const body = {
        locationId,
        orderId: extra.orderId,
        lines: [{ orderItemId: extra.orderItemId, qty: "101" }],
        approvalReason: "Authorized excess",
      };
      await assert.rejects(receiveAndPostGoods(session, body, key()));
      const previous = process.env.GRN_OVER_RECEIPT_PCT;
      try {
        process.env.GRN_OVER_RECEIPT_PCT = "1";
        await assert.rejects(
          receiveAndPostGoods(
            { ...session, roles: new Set(), permissions: new Set(["purchase.manage"]) },
            body,
            key(),
          ),
        );
        const result = await receiveAndPostGoods(session, body, key());
        assert.equal(
          (await prisma.goodsReceipt.findUniqueOrThrow({ where: { id: result.id } })).approvedBy,
          userId,
        );
      } finally {
        if (previous === undefined) delete process.env.GRN_OVER_RECEIPT_PCT;
        else process.env.GRN_OVER_RECEIPT_PCT = previous;
      }
    });
    const poLine = await po("5000");
    await t.test("PO PDF and simulated supplier email", async () => {
      const order = await prisma.purchaseOrder.findUniqueOrThrow({
        where: { id: poLine.orderId },
        include: { supplier: true, plant: true, items: true },
      });
      const content = await purchasePdf(order);
      assert.equal(content.subarray(0, 5).toString(), "%PDF-");
      const previous = process.env.SMTP_LOG_ONLY;
      try {
        process.env.SMTP_LOG_ONLY = "1";
        const result = await sendEmail({
          to: "supplier@example.test",
          subject: order.number,
          text: "Test PO",
          attachments: [{ filename: "PO.pdf", content }],
        });
        assert.equal(result.messageId, "log-only");
      } finally {
        if (previous === undefined) delete process.env.SMTP_LOG_ONLY;
        else process.env.SMTP_LOG_ONLY = previous;
      }
    });
    const receipt = await receiveAndPostGoods(
      session,
      {
        locationId,
        orderId: poLine.orderId,
        freight: "5000",
        lines: [{ orderItemId: poLine.orderItemId, qty: "5000" }],
      },
      key(),
    );
    const batchId = (await prisma.goodsReceiptItem.findFirstOrThrow({ where: { receiptId: receipt.id } }))
      .batchId!;
    const source = await balance(batchId);
    const rack = await prisma.storageLocation.findUniqueOrThrow({ where: { id: locationId } });
    const wip = await post({
      action: "location",
      code: key(),
      name: "Slitting",
      warehouseId: rack.warehouseId,
      active: true,
    });
    const processData = {
      action: "process",
      name: "Slitting",
      locationId: wip.id,
      active: true,
      rate: "2",
      toleranceKg: "0",
      inputs: [materialId],
      outputs: [materialId],
      successors: [],
    };
    const sl = await post({ ...processData, code: key() });
    const plan = {
      action: "plan",
      route: [sl.id],
      productId: materialId,
      locationId,
      inputQty: "1000",
      targetQty: "950",
      targetKg: "950",
      operator: "Test",
      priority: "normal",
      plannedCost: "53000",
      requiredDate: "2027-01-01",
    };
    const order = await post(plan);
    const issue = {
      action: "issue",
      orderId: order.id,
      balanceId: source.id,
      processId: sl.id,
      operator: "Test",
      qty: "1000",
      kg: "1000",
    };
    const token = key();
    const [issued, replay] = await Promise.all([
      postLotCommand(session, issue, token),
      postLotCommand(session, issue, token),
    ]);
    assert.equal(issued.id, replay.id);
    assert.equal((await balance(batchId)).availableQty.toNumber(), 4000);
    assert.equal((await balance(batchId, wip.id)).wipQty.toNumber(), 1000);
    const now = new Date().toISOString();
    const complete = {
      action: "complete",
      orderId: order.id,
      operator: "Test",
      machine: "SL",
      startedAt: now,
      endedAt: now,
      inputs: [{ issueId: issued.id, kg: "1000", qty: "1000" }],
      lossKg: "0",
      extraCost: "0",
      scrapValue: "0",
      outputs: [
        { kind: "good", materialId, qty: "950", kg: "950" },
        { kind: "scrap", materialId, qty: "50", kg: "50" },
      ],
    };
    await assert.rejects(post({ ...complete, lossKg: "1" }));
    const stage = await post(complete);
    const output = await prisma.materialBatch.findFirstOrThrow({
      where: { stageId: stage.id, lotKind: "finished" },
      include: { parentLinks: true },
    });
    const scrap = await prisma.materialBatch.findFirstOrThrow({
      where: { stageId: stage.id, lotKind: "scrap" },
    });
    assert.equal(output.parentLinks[0].parentBatchId, batchId);
    assert.equal(output.lotValue?.toNumber(), 53000);
    assert.equal((await balance(batchId, wip.id)).wipQty.toNumber(), 0);
    assert.equal((await balance(scrap.id, wip.id)).scrapQty.toNumber(), 50);
    assert.equal((await balance(output.id)).qcHoldQty.toNumber(), 950);
    await inspect(output.id);
    assert.equal((await balance(output.id)).finishedQty.toNumber(), 950);
    await post({ action: "close", orderId: order.id, reason: "Target met" });
    await t.test("trading reserves and dispatches a specific sales line", async () => {
      const customerId = key(),
        salesOrderItemId = key();
      await prisma.customer.create({ data: { id: customerId, plantId, code: key(), name: "Test" } });
      await prisma.salesOrder.create({
        data: {
          id: key(),
          number: key(),
          plantId,
          customerId,
          status: "ready_for_dispatch",
          items: { create: { id: salesOrderItemId, productId: materialId, qtyOrdered: "30", uom: "KG" } },
        },
      });
      await post({ action: "reserve", balanceId: source.id, salesOrderItemId, qty: "30" });
      const dispatch = { customerId, salesOrderItemId, batchId, deliveryAddress: "Test address", qty: "30" };
      await dispatchGoods(session, dispatch, key());
      assert.equal((await balance(batchId)).reservedQty.toNumber(), 0);
      assert.equal((await balance(batchId)).availableQty.toNumber(), 3970);
    });
    await t.test("many-to-many genealogy, piece conversion, authorized loss and cost", async () => {
      const pieces = await prisma.materialMaster.create({
        data: {
          id: key(),
          plantId,
          name: "Component",
          code: key(),
          shape: "circle_blank",
          category: "finished",
          uom: "PCS",
        },
      });
      const step = await post({ ...processData, code: key(), outputs: [pieces.id] });
      const orderId = (
        await post({
          ...plan,
          productId: pieces.id,
          route: [step.id],
          inputQty: "10",
          targetQty: "6",
          targetKg: "9",
        })
      ).id;
      const received = await po("10");
      const r = await receiveAndPostGoods(
        session,
        {
          orderId: received.orderId,
          locationId,
          lines: ["4", "6"].map((qty) => ({ orderItemId: received.orderItemId, qty })),
        },
        key(),
      );
      const lines = await prisma.goodsReceiptItem.findMany({ where: { receiptId: r.id } });
      const inputs = [];
      for (const line of lines) {
        const qty = line.deliveredQty.toString();
        const batch = await balance(line.batchId!);
        const note = await post({ ...issue, orderId, processId: step.id, balanceId: batch.id, qty, kg: qty });
        inputs.push({ issueId: note.id, qty, kg: qty });
      }
      const result = {
        ...complete,
        orderId,
        inputs,
        outputs: ["4", "5"].map((kg) => ({ materialId: pieces.id, kind: "good", qty: "3", kg })),
        lossKg: "1",
        reason: "Authorized test",
      };
      await assert.rejects(
        postLotCommand(
          { ...session, roles: new Set(), permissions: new Set(["production.manage"]) },
          result,
          key(),
        ),
      );
      const done = await post(result);
      const lots = await prisma.materialBatch.findMany({
        where: { stageId: done.id },
        include: { parentLinks: true },
      });
      assert.equal(lots.length, 2);
      assert.ok(lots.every((l) => l.parentLinks.length === 2 && l.receivedUom === "PCS"));
      assert.equal(lots[0].lotValue!.plus(lots[1].lotValue!).toNumber(), 520);
    });
    await t.test("partial completion transfers on QC and preserves WIP, return and reversal", async () => {
      const first = await post({ ...processData, code: key(), successors: [sl.id] });
      const orderId = (await post({ ...plan, route: [first.id, sl.id] })).id;
      const allocation = { ...issue, orderId, processId: first.id, qty: "100", kg: "100" };
      const issueId = (await post(allocation)).id;
      const result = await post({
        ...complete,
        orderId,
        inputs: [{ issueId, kg: "60", qty: "60" }],
        outputs: [{ kind: "good", materialId, kg: "60", qty: "60" }],
      });
      const mid = await prisma.materialBatch.findFirstOrThrow({ where: { stageId: result.id } });
      await inspect(mid.id);
      assert.equal((await balance(mid.id, wip.id)).wipQty.toNumber(), 60);
      await post({
        action: "return",
        orderId,
        issueId,
        kg: "40",
        qty: "40",
        reason: "Unused",
        reverse: false,
      });
      assert.equal((await balance(batchId, wip.id)).wipQty.toNumber(), 0);
      const undo = (await post(allocation)).id;
      await post({
        action: "return",
        orderId,
        issueId: undo,
        qty: "100",
        kg: "100",
        reason: "Reversed",
        reverse: true,
      });
      await assert.rejects(post({ ...allocation, kg: "-1" }));
      const concurrent = await Promise.allSettled(
        [1, 2].map(() => post({ ...allocation, kg: "3000", qty: "3000" })),
      );
      assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await balance(batchId)).availableQty.toNumber(), 910);
    });
  },
);
