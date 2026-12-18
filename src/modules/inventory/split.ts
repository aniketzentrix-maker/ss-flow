import { z } from "zod";
import { toMilli } from "@/lib/domain/qty";

const amount = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const positive = amount.refine(v => /[1-9]/.test(v), "Enter a positive value");
export const splitSchema = z.object({
  batchId: z.string().uuid(),
  locationId: z.string().uuid(),
  input: positive,
  scrap: amount,
  loss: amount,
  reason: z.string().trim().min(3).max(500),
  outputs: z.array(z.object({
    kg: positive,
    width: positive.or(z.literal("")),
    length: positive.or(z.literal("")),
  })).min(1).max(12),
}).refine(data => {
  const weights = [data.input, data.scrap, data.loss, ...data.outputs.map(row => row.kg)];
  if (weights.some(value => !amount.safeParse(value).success)) return false;
  return toMilli(data.input) === weights.slice(1).reduce((sum,v) => sum + toMilli(v), 0n);
}, "Output, scrap and loss must add up to the input weight.");
