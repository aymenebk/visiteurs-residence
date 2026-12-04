// Plate check shared by the entry and exit flows (002:T020, T022; FR-003, FR-004).
import { isStandardPlate, normalizePlate } from "@visiteurs/contract";

export interface PlateCheck {
  normalized: string;
  standard: boolean;
  /** Validation allowed: a plate, standard or explicitly confirmed by the guard. */
  canValidate: boolean;
}

export function checkPlate(plateText: string, confirmed: boolean): PlateCheck {
  const normalized = normalizePlate(plateText);
  const standard = normalized !== "" && isStandardPlate(normalized);
  return { normalized, standard, canValidate: normalized !== "" && (standard || confirmed) };
}
