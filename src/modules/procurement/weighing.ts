import { fromMilli, toMilli } from "@/lib/domain/qty";
import { AppError } from "@/lib/errors";

export type Weighing = {
  grossWeight?: string;
  tareWeight?: string;
  actualWeight?: string;
  weightUnit?: string;
};

export function weighReceipt(line: Weighing) {
  const factor = line.weightUnit === "MT" ? 1000n : 1n;
  const gross = line.grossWeight ? toMilli(line.grossWeight) * factor : null;
  const tare = toMilli(line.tareWeight || "0") * factor;
  const net = line.actualWeight ? toMilli(line.actualWeight) * factor : null;
  if (tare < 0n || (gross === null ? tare !== 0n : gross <= tare) ||
      (net !== null && (net <= 0n || (gross !== null && gross - tare !== net)))) {
    throw new AppError(400, "VALIDATION", "Gross must exceed tare and net must equal gross minus tare.");
  }
  return {
    grossKg: gross === null ? null : fromMilli(gross),
    tareKg: gross === null ? null : fromMilli(tare),
    actualWeight: gross !== null ? fromMilli(gross - tare) : net === null ? null : fromMilli(net),
  };
}
