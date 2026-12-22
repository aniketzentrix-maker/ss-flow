import { Decimal as D } from "@prisma/client/runtime/library";
import type { Prisma } from "@prisma/client";
import { AppError } from "../errors";
import type { Buckets } from "../domain/buckets";
import { fromMilli } from "../domain/qty";

export type Measures = Record<string, { kg: string; cost: string }>;

// Cumulative allocation rounds boundaries instead of individual shares. The
// final boundary equals the original amount, even with many very small lots.
export function allocate(total: D, weights: D[], precision = 2) {
  const sum = weights.reduce((a, b) => a.plus(b), new D(0));
  if (!sum.gt(0)) throw new AppError(400, "WEIGHT", "Enter positive measured weight.");
  let cursor = new D(0),
    previous = new D(0);
  return weights.map((weight) => {
    cursor = cursor.plus(weight);
    const boundary = total.times(cursor).div(sum).toDecimalPlaces(precision);
    const portion = boundary.minus(previous);
    previous = boundary;
    return portion;
  });
}

export function moveMeasures(
  raw: Prisma.JsonValue,
  before: Buckets,
  after: Buckets,
  amount: bigint,
  weight?: string,
  value?: string,
) {
  const measures = { ...(raw as Measures) };
  const keys = Object.keys(before) as (keyof Buckets)[];
  const from = keys.find((k) => before[k] > after[k]);
  const to = keys.find((k) => after[k] > before[k]);
  const source = from && measures[from];
  let kg = weight ? new D(weight) : null;
  let cost = value ? new D(value) : null;
  if (from && source) {
    const ratio = new D(fromMilli(amount)).div(fromMilli(before[from]));
    const full = amount === before[from];
    kg ??= ratio.times(source.kg).toDecimalPlaces(3, D.ROUND_DOWN);
    cost ??= ratio.times(source.cost).toDecimalPlaces(6, D.ROUND_DOWN);
    if (
      !kg.gt(0) ||
      cost.lt(0) ||
      kg.gt(source.kg) ||
      cost.gt(source.cost) ||
      full !== kg.eq(source.kg) ||
      (full && !cost.eq(source.cost))
    )
      throw new AppError(409, "LOT_BALANCE", "Weight or cost does not reconcile with this bucket.");
    measures[from] = {
      kg: new D(source.kg).minus(kg).toFixed(3),
      cost: new D(source.cost).minus(cost).toFixed(6),
    };
  }
  if (to && kg && cost) {
    measures[to] = {
      kg: kg.plus(measures[to]?.kg ?? 0).toFixed(3),
      cost: cost.plus(measures[to]?.cost ?? 0).toFixed(6),
    };
  }
  return { measures, weightKg: kg?.toFixed(3), movementValue: cost?.toFixed(6) };
}
