// Spike 002:T005 — attempts saved in the app's document directory so a restart loses nothing.
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import type { Attempt, DeviceInfo } from "./metrics";

const FILE_NAME = "spike-ocr-attempts.json";

function file(): File {
  return new File(Paths.document, FILE_NAME);
}

export function loadAttempts(): Attempt[] {
  const f = file();
  if (!f.exists) return [];
  try {
    return JSON.parse(f.textSync()) as Attempt[];
  } catch {
    return [];
  }
}

export function saveAttempts(attempts: Attempt[]): void {
  file().writeSync(JSON.stringify(attempts));
}

export function photoBytes(uri: string): number | null {
  try {
    return new File(uri).size;
  } catch {
    return null;
  }
}

export function deviceInfo(): DeviceInfo {
  const c = Platform.constants as unknown as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    brand: str(c["Brand"]),
    model: str(c["Model"]),
    androidRelease: str(c["Release"]),
    apiLevel: Platform.Version,
  };
}
