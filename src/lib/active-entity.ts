import { AppError } from "@/lib/errors";

/** Single operational plant for the whole app (second plants stay in DB but are out of scope). */
export const ACTIVE_ENTITY_PLANT_CODE =
  process.env.ACTIVE_ENTITY_PLANT_CODE?.trim() || "PLANT-01";

export function activeEntityPlantCode() {
  return ACTIVE_ENTITY_PLANT_CODE;
}

/** True when a plant code is the configured operational entity. */
export function isActiveEntityPlantCode(code: string | null | undefined) {
  return (code ?? "").trim().toUpperCase() === ACTIVE_ENTITY_PLANT_CODE.toUpperCase();
}

/**
 * Reject writes that target a non-active plant.
 * Call after resolving the plant row (or when the client sends a plantId that must match session).
 */
export function assertActiveEntityPlant(input: {
  plantId: string;
  plantCode?: string | null;
  allowedPlantIds: string[];
}) {
  if (!input.allowedPlantIds.includes(input.plantId)) {
    throw new AppError(403, "FORBIDDEN", "This plant is outside your access.");
  }
  if (input.plantCode != null && !isActiveEntityPlantCode(input.plantCode)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      `Only ${ACTIVE_ENTITY_PLANT_CODE} is active. Other plants cannot be used.`,
    );
  }
}
