// ML Kit wrapper (002:T019, research D-1): on-device, bundled Latin model, still photo only.
import TextRecognition from "@react-native-ml-kit/text-recognition";

import { readPlate, type PlateReading } from "./readPlate";

export interface OcrOutcome {
  /** Null when ML Kit failed or read no digit: the guard types the plate (FR-003). */
  reading: PlateReading | null;
  ocrMs: number;
}

/** Reads the plate on the compressed photo (the one sent with the visit). Never throws. */
export async function recognizePlate(uri: string): Promise<OcrOutcome> {
  const started = performance.now();
  try {
    const result = await TextRecognition.recognize(uri);
    return { reading: readPlate(result), ocrMs: Math.round(performance.now() - started) };
  } catch {
    return { reading: null, ocrMs: Math.round(performance.now() - started) };
  }
}
