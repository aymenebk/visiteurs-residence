import type { SecureStorage } from "./storage";

const TOKEN_KEY = "session.token";
const DEVICE_ID_KEY = "session.deviceId";

/** Codes that mean the stored token is no longer usable (rbac-and-errors.md). */
export const UNAUTHORIZED_CODES = [
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
] as const;
export type UnauthorizedCode = (typeof UNAUTHORIZED_CODES)[number];

export function isUnauthorizedCode(code: string): code is UnauthorizedCode {
  return (UNAUTHORIZED_CODES as readonly string[]).includes(code);
}

export type UnauthorizedListener = (code: UnauthorizedCode) => void;

/**
 * Session token and device id, kept in secure storage only (R-10). The token is never logged.
 * The device id is a random UUID created on the first launch and kept for the app's lifetime.
 */
export class SessionStore {
  private token: string | null = null;
  private deviceId: string | null = null;
  private readonly listeners = new Set<UnauthorizedListener>();

  constructor(
    private readonly storage: SecureStorage,
    private readonly generateId: () => string,
  ) {}

  /** Reads the stored token and creates the device id on first launch. Call once at startup. */
  async load(): Promise<void> {
    this.token = await this.storage.get(TOKEN_KEY);
    let id = await this.storage.get(DEVICE_ID_KEY);
    if (id === null) {
      id = this.generateId();
      await this.storage.set(DEVICE_ID_KEY, id);
    }
    this.deviceId = id;
  }

  getToken(): string | null {
    return this.token;
  }

  getDeviceId(): string {
    if (this.deviceId === null) throw new Error("SessionStore.load() must be called first");
    return this.deviceId;
  }

  async setToken(token: string): Promise<void> {
    await this.storage.set(TOKEN_KEY, token);
    this.token = token;
  }

  async clear(): Promise<void> {
    this.token = null;
    await this.storage.remove(TOKEN_KEY);
  }

  /** Registers the global 401 handler (e.g. navigate back to login). Returns an unsubscribe. */
  onUnauthorized(listener: UnauthorizedListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * To be called by the API layer on any 401 for an authenticated request: drops the token, then
   * notifies listeners. Returns false (and does nothing) for other error codes.
   */
  async handleError(code: string): Promise<boolean> {
    if (!isUnauthorizedCode(code)) return false;
    await this.clear();
    this.listeners.forEach((listener) => listener(code));
    return true;
  }
}
