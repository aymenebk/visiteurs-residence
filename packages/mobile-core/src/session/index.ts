import * as Crypto from "expo-crypto";
import { expoSecureStorage } from "./storage";
import { SessionStore } from "./SessionStore";

export * from "./config";
export * from "./storage";
export * from "./SessionStore";

/** Production session store: Android Keystore + random UUID device id. */
export function createSessionStore(): SessionStore {
  return new SessionStore(expoSecureStorage, () => Crypto.randomUUID());
}
