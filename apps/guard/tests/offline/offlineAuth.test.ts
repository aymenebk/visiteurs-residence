// 005:T004 — offline sign-in: scrypt verifier, 5 failures → 15 min lockout, 7-day limit.
// Node's scrypt and a memory storage stand in for react-native-quick-crypto and the Keystore;
// the phone side is checked by the spike (T002).
import { createMemoryStorage } from "@visiteurs/mobile-core/testing";

import {
  OFFLINE_LOCKOUT_MS,
  OFFLINE_MAX_AGE_MS,
  OfflineAuth,
} from "../../src/offline/auth/offlineAuth";
import { nodeKdf, TEST_SCRYPT_PARAMS } from "../support/nodeKdf";

const GUARD_ID = "00000000-0000-4000-8000-000000000001";
const MINUTE = 60_000;

function setup(initial: Record<string, string> = {}) {
  const storage = createMemoryStorage(initial);
  const clock = { now: Date.parse("2026-12-08T10:00:00.000Z") };
  const auth = new OfflineAuth({
    storage,
    kdf: nodeKdf,
    now: () => clock.now,
    params: TEST_SCRYPT_PARAMS,
  });
  return { storage, clock, auth };
}

async function withG01(overrides: Record<string, string> = {}) {
  const s = setup(overrides);
  await s.auth.rememberLogin({ guardId: GUARD_ID, identifier: "g01", password: "Gardien01" });
  return s;
}

describe("sign-in with the verifier", () => {
  it("accepts the right password offline after an online login", async () => {
    const { auth } = await withG01();
    expect(await auth.signIn("g01", "Gardien01")).toEqual({
      status: "ok",
      guardId: GUARD_ID,
      identifier: "g01",
    });
  });

  it("treats the identifier like the server: trimmed, case-insensitive", async () => {
    const { auth } = await withG01();
    expect((await auth.signIn("  G01 ", "Gardien01")).status).toBe("ok");
  });

  it("refuses a wrong password and counts the attempts left", async () => {
    const { auth } = await withG01();
    expect(await auth.signIn("g01", "nope")).toEqual({ status: "invalid", attemptsLeft: 4 });
    expect(await auth.signIn("g01", "nope")).toEqual({ status: "invalid", attemptsLeft: 3 });
  });

  it("is unavailable for a guard who never signed in online on this phone", async () => {
    const { auth } = await withG01();
    expect(await auth.signIn("g02", "Gardien02")).toEqual({ status: "unavailable" });
    expect(await auth.signIn("not a valid id!", "x")).toEqual({ status: "unavailable" });
    expect(await auth.canSignInOffline("g02")).toBe(false);
    expect(await auth.canSignInOffline("g01")).toBe(true);
  });

  it("never stores the readable password", async () => {
    const { storage } = await withG01();
    const raw = (await storage.get("offline_verifier.g01"))!;
    expect(raw).not.toContain("Gardien01");
    expect(JSON.parse(raw)).toMatchObject({ guardId: GUARD_ID, identifier: "g01" });
  });

  it("uses a new salt at every online login, and the new password replaces the old one", async () => {
    const { auth, storage } = await withG01();
    const first = JSON.parse((await storage.get("offline_verifier.g01"))!) as { salt: string };
    await auth.rememberLogin({ guardId: GUARD_ID, identifier: "g01", password: "Nouveau2026" });
    const second = JSON.parse((await storage.get("offline_verifier.g01"))!) as { salt: string };
    expect(second.salt).not.toBe(first.salt);
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("invalid");
    expect((await auth.signIn("g01", "Nouveau2026")).status).toBe("ok");
  });
});

describe("lockout: 5 failures → 15 minutes", () => {
  async function failFiveTimes(auth: OfflineAuth) {
    for (let i = 0; i < 4; i++) await auth.signIn("g01", "nope");
    return auth.signIn("g01", "nope");
  }

  it("locks on the fifth failure, and then even the right password is refused", async () => {
    const { auth, clock } = await withG01();
    const fifth = await failFiveTimes(auth);
    expect(fifth).toEqual({ status: "locked", until: clock.now + OFFLINE_LOCKOUT_MS });
    expect(await auth.signIn("g01", "Gardien01")).toMatchObject({ status: "locked" });
  });

  it("stays locked for 15 minutes, then accepts the right password", async () => {
    const { auth, clock } = await withG01();
    await failFiveTimes(auth);
    clock.now += 14 * MINUTE + 59_000;
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("locked");
    clock.now += 2_000;
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
  });

  it("starts a new count after a lock has run out", async () => {
    const { auth, clock } = await withG01();
    await failFiveTimes(auth);
    clock.now += 16 * MINUTE;
    expect(await auth.signIn("g01", "nope")).toEqual({ status: "invalid", attemptsLeft: 4 });
  });

  it("is kept across an app restart (secure storage, not memory)", async () => {
    const { auth, storage, clock } = await withG01();
    await failFiveTimes(auth);
    const restarted = new OfflineAuth({
      storage,
      kdf: nodeKdf,
      now: () => clock.now,
      params: TEST_SCRYPT_PARAMS,
    });
    expect((await restarted.signIn("g01", "Gardien01")).status).toBe("locked");
  });

  it("is per guard", async () => {
    const { auth } = await withG01();
    await auth.rememberLogin({ guardId: "g02-id", identifier: "g02", password: "Gardien02" });
    await failFiveTimes(auth);
    expect((await auth.signIn("g02", "Gardien02")).status).toBe("ok");
  });

  it("a good password resets the failures", async () => {
    const { auth } = await withG01();
    await auth.signIn("g01", "nope");
    await auth.signIn("g01", "nope");
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
    expect(await auth.signIn("g01", "nope")).toEqual({ status: "invalid", attemptsLeft: 4 });
  });

  it("an online login clears an offline lockout", async () => {
    const { auth } = await withG01();
    await failFiveTimes(auth);
    await auth.rememberLogin({ guardId: GUARD_ID, identifier: "g01", password: "Gardien01" });
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
  });
});

describe("7-day limit since the last online sign-in (FR-012)", () => {
  it("still allows exactly 7 days, refuses after", async () => {
    const { auth, clock } = await withG01();
    clock.now += OFFLINE_MAX_AGE_MS;
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
    clock.now += 1;
    expect(await auth.signIn("g01", "Gardien01")).toEqual({ status: "expired" });
    expect(await auth.canSignInOffline("g01")).toBe(false);
  });

  it("an offline sign-in does not extend the period; an online login does", async () => {
    const { auth, clock } = await withG01();
    clock.now += 6 * 24 * 3600 * 1000;
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
    clock.now += 2 * 24 * 3600 * 1000;
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("expired");
    await auth.rememberLogin({ guardId: GUARD_ID, identifier: "g01", password: "Gardien01" });
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
  });

  it("says « expired » without checking the password, and without counting a failure", async () => {
    const { auth, clock } = await withG01();
    clock.now += OFFLINE_MAX_AGE_MS + 1;
    for (let i = 0; i < 10; i++)
      expect(await auth.signIn("g01", "nope")).toEqual({ status: "expired" });
    await auth.rememberLogin({ guardId: GUARD_ID, identifier: "g01", password: "Gardien01" });
    expect(await auth.signIn("g01", "nope")).toEqual({ status: "invalid", attemptsLeft: 4 });
  });
});

describe("forgetting and damaged storage", () => {
  it("forget() deletes the verifier and the lockout (revoked session, refused online login)", async () => {
    const { auth, storage } = await withG01();
    await auth.signIn("g01", "nope");
    await auth.forget("g01");
    expect(await storage.get("offline_verifier.g01")).toBeNull();
    expect(await storage.get("offline_lockout.g01")).toBeNull();
    expect(await auth.signIn("g01", "Gardien01")).toEqual({ status: "unavailable" });
  });

  it("treats a damaged verifier as absent instead of crashing", async () => {
    const { auth } = setup({ "offline_verifier.g01": "{not json" });
    expect(await auth.signIn("g01", "Gardien01")).toEqual({ status: "unavailable" });
    const incomplete = setup({ "offline_verifier.g01": JSON.stringify({ guardId: "x" }) });
    expect(await incomplete.auth.signIn("g01", "Gardien01")).toEqual({ status: "unavailable" });
  });

  it("treats a damaged lockout record as no failures", async () => {
    const { auth, storage } = await withG01();
    await storage.set("offline_lockout.g01", "garbage");
    expect((await auth.signIn("g01", "Gardien01")).status).toBe("ok");
  });
});
