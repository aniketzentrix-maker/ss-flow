import { z } from "zod";

const id = z.string().uuid();
const text = z.string().trim().min(1).max(150);
const qty = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/, "Use up to three decimal places.");
const positive = qty.refine((v) => Number(v) > 0, "Enter a positive quantity.");
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const reason = z.string().trim().min(3).max(500);
const code = text.toUpperCase().regex(/^[A-Z0-9_-]+$/);
const allocation = z.object({ qty: positive, kg: positive });
const output = allocation.extend({
  kind: z.enum(["good", "scrap", "remnant", "reject", "rework"]),
  materialId: id,
  batchNo: text.optional(),
  pieces: z.coerce.number().int().positive().max(2147483647).optional(),
  width: positive.optional(),
  length: positive.optional(),
  diameter: positive.optional(),
  thickness: positive.optional(),
  grade: text.optional(),
  finish: text.optional(),
});
export const lotCommand = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("location"),
    id: id.optional(),
    warehouseId: id,
    code,
    name: text,
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("process"),
    id: id.optional(),
    code,
    name: text,
    active: z.boolean(),
    locationId: id,
    inputs: z.array(id),
    outputs: z.array(id),
    successors: z.array(id),
    rate: money,
    toleranceKg: qty,
  }),
  z.object({
    action: z.literal("plan"),
    productId: id,
    locationId: id,
    inputQty: positive,
    targetQty: positive,
    targetKg: positive,
    route: z.array(id).min(1).max(20),
    operator: text,
    targetSpec: text.optional(),
    priority: z.enum(["normal", "high", "urgent"]),
    plannedCost: money,
    requiredDate: z.string().date(),
    remarks: text.optional(),
    salesOrderItemId: id.optional(),
    bomHeaderId: id.optional(),
  }),
  allocation.extend({
    action: z.literal("issue"),
    balanceId: id,
    orderId: id,
    processId: id,
    operator: text,
    remarks: text.optional(),
  }),
  allocation.extend({ action: z.literal("return"), orderId: id, issueId: id, reason, reverse: z.boolean() }),
  z.object({
    action: z.literal("complete"),
    orderId: id,
    inputs: z
      .array(allocation.extend({ issueId: id }))
      .min(1)
      .max(40),
    outputs: z.array(output).min(1).max(40),
    lossKg: qty,
    scrapValue: money,
    extraCost: money,
    reason: reason.optional(),
    machine: text,
    operator: text,
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime(),
  }),
  z.object({
    action: z.literal("dispose"),
    balanceId: id,
    qty: positive,
    reason,
    method: z.enum(["supplier_return", "disposal"]),
  }),
  z.object({
    action: z.literal("openingValue"),
    balanceId: id,
    qty: positive,
    kg: positive,
    value: money,
    reason,
  }),
  z.object({ action: z.literal("cancelDraft"), receiptId: id, reason }),
  z.object({ action: z.literal("reserve"), balanceId: id, salesOrderItemId: id, qty: positive }),
  z.object({ action: z.literal("close"), orderId: id, reason }),
  z.object({ action: z.literal("closeLine"), orderId: id, itemId: id, reason }),
]);
export type Command = z.infer<typeof lotCommand>;
export type Step = {
  id: string;
  code: string;
  name: string;
  locationId: string;
  inputs: string[];
  outputs: string[];
  rate: string;
  toleranceKg: string;
};
