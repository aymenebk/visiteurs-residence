import type { SecureStorage } from "../session/storage";

/** In-memory `SecureStorage` for tests (import from `@visiteurs/mobile-core/testing`). */
export function createMemoryStorage(initial: Record<string, string> = {}): SecureStorage {
  const data = new Map(Object.entries(initial));
  return {
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}
