// 005:T018, T020, T021, T022 — the app's offline runtime as it is wired: the real store.ts on a
// node:sqlite stand-in for expo-sqlite, NetInfo driven by the test, the contract mock as server.
// Caches are filled while online, items leave when the network returns, the header follows the queue,
// signing out with items waiting asks first, refused items are listed and acknowledged.
import type { NetInfoState } from "@react-native-community/netinfo";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { randomUUID } from "node:crypto";
import { useState } from "react";

import SignedInLayout from "../../app/(home)/_layout";
import RefusedRoute from "../../app/(home)/offline/refused";
import { AppShell } from "../../src/AppShell";
import { withClockCheck } from "../../src/offline/clock";
import { OfflineRuntime } from "../../src/offline/OfflineRuntime";
import { openOfflineStore } from "../../src/offline/store";
import { syncInBackground } from "../../src/offline/sync/background";
import { SessionProvider } from "../../src/session/SessionContext";
import { setupMock } from "../support/mockApi";

jest.setTimeout(10_000);

type Net = Pick<NetInfoState, "isConnected" | "isInternetReachable">;
const mockNet = { listener: undefined as unknown as (state: Net) => void };
const mockDisk = { free: 10 * 1024 ** 3 };
const mockSecure = new Map<string, string>();

jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    fetch: () => Promise.resolve({ isConnected: true, isInternetReachable: true }),
    addEventListener: (listener: (state: Net) => void) => {
      mockNet.listener = listener;
      return () => undefined;
    },
  },
}));
jest.mock("expo-sqlite", () => {
  const { openExpoDatabase } =
    jest.requireActual<typeof import("../support/expoSqlite")>("../support/expoSqlite");
  return { openDatabaseAsync: () => Promise.resolve(openExpoDatabase()) };
});
jest.mock("expo-file-system", () => ({
  Paths: {
    document: "documents",
    get availableDiskSpace() {
      return mockDisk.free;
    },
  },
  Directory: class {
    exists = true;
  },
  File: class {
    exists = false;
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: (key: string) => Promise.resolve(mockSecure.get(key) ?? null),
  setItemAsync: (key: string, value: string) => Promise.resolve(void mockSecure.set(key, value)),
  deleteItemAsync: (key: string) => Promise.resolve(void mockSecure.delete(key)),
}));
jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));
jest.mock("expo-background-task", () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
}));

const PRESENT = "7654321.456.16"; // seeded, inside
const REFUSED = "0000000.000.00"; // the mock always quarantines it

const network = (up: boolean, mock: ReturnType<typeof setupMock>) =>
  act(() => {
    mock.setNetworkDown(!up);
    mockNet.listener({ isConnected: up, isInternetReachable: up });
  });

async function start() {
  const mock = setupMock();
  await mock.store.load();
  const session = await mock.api.guardLogin({
    identifier: "g01",
    password: "Gardien01",
    deviceId: mock.store.getDeviceId(),
  });
  await mock.store.setToken(session.token);
  // renderRouter turns fake timers on, but the mock answers through real I/O: the app is mounted
  // only once the real timers are back.
  let mountApp!: () => void;
  function Root() {
    const [mounted, setMounted] = useState(false);
    mountApp = () => setMounted(true);
    return mounted ? (
      <SessionProvider store={mock.store} api={mock.api}>
        <OfflineRuntime>
          <AppShell />
        </OfflineRuntime>
      </SessionProvider>
    ) : null;
  }
  await renderRouter(
    {
      _layout: Root,
      "(home)/_layout": SignedInLayout,
      "(home)/home": () => null,
      "(home)/offline/refused": RefusedRoute,
      "login/index": () => null,
    },
    { initialUrl: "/home" },
  );
  jest.useRealTimers();
  await act(() => mountApp());
  await waitFor(() => screen.getByTestId("guard-header"));
  return { mock, guardId: session.guard!.id, store: await openOfflineStore() };
}

const entry = (plate: string) => ({
  idempotencyKey: randomUUID(),
  capturedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  plate,
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: true,
  closePreviousOpenVisit: false,
});

afterEach(async () => {
  mockDisk.free = 10 * 1024 ** 3;
  const { queue, sync, cache } = await openOfflineStore();
  // The store lives as long as the process: empty it for the next test.
  for (const item of await queue.list("pending")) {
    await queue.markSending(item.idempotencyKey);
    await queue.markSynced(item.idempotencyKey, null);
    await queue.finishSynced(item.idempotencyKey);
  }
  for (const item of await queue.list("quarantined")) await queue.acknowledge(item.idempotencyKey);
  await sync.sync({ force: true });
  await cache.clear();
});

it("fills the caches while online, so vehicles and Blocs are known once offline", async () => {
  const { mock, store } = await start();
  await waitFor(async () => expect(await store.knowledge.blocs()).toHaveLength(11));
  await network(false, mock);
  expect(await store.knowledge.lookup(PRESENT)).toMatchObject({
    known: true,
    alreadyPresent: true,
  });
});

it("shows what waits, then sends it by itself when the network returns", async () => {
  const { mock, guardId, store } = await start();
  await network(false, mock);
  await waitFor(() => screen.getByText("Hors connexion"));
  await act(() => store.capture.entry(entry("1111111.222.33"), { guardId }));
  await waitFor(() => screen.getByText(/1 élément en attente · Plus ancien : 5 min/));

  await network(true, mock);
  await waitFor(() => expect(screen.queryByTestId("offline-banner")).toBeNull());
  expect((await mock.api.lookupVehicle({ plate: "1111111.222.33" })).openVisit).not.toBeNull();
});

it("asks before signing out with items waiting, and keeps them", async () => {
  const { mock, guardId, store } = await start();
  await network(false, mock);
  await act(() => store.capture.entry(entry("2222222.222.33"), { guardId }));
  await waitFor(() => screen.getByText(/1 élément en attente/));

  await fireEvent.press(screen.getByTestId("logout-button"));
  expect(screen.getByTestId("logout-pending")).toHaveTextContent(/1 élément\(s\) en attente/);
  await fireEvent.press(screen.getByTestId("logout-pending-cancel"));
  expect(screen).toHavePathname("/home");

  await fireEvent.press(screen.getByTestId("logout-button"));
  await fireEvent.press(screen.getByTestId("logout-pending-confirm"));
  await waitFor(() => expect(screen).toHavePathname("/login"));
  expect((await store.queue.waiting()).count).toBe(1);
});

it("lists the guard's refused items with the reason, until acknowledged", async () => {
  const { mock, guardId, store } = await start();
  await network(false, mock);
  const mine = await store.capture.entry(entry(REFUSED), { guardId });
  const other = await store.capture.entry(entry(REFUSED), {
    guardId: "00000000-0000-4000-8000-00000000dead",
  });
  await network(true, mock);

  // The other guard's refusal is not shown: only its author can acknowledge it.
  await waitFor(() => expect(screen.getByTestId("open-refused")).toHaveTextContent("Refusés (1)"));
  await fireEvent.press(screen.getByTestId("open-refused"));
  await waitFor(() => screen.getByTestId(`refused-${mine.idempotencyKey}`));
  expect(screen.getByTestId(`refused-${mine.idempotencyKey}`)).toHaveTextContent(
    /Entrée · 0000000\.000\.00.*Bloc 05 · Apt 12.*antérieure à l.entrée/,
  );
  await fireEvent.press(screen.getByTestId(`acknowledge-${mine.idempotencyKey}`));
  await waitFor(() => screen.getByTestId("refused-empty"));
  expect(await store.queue.get(mine.idempotencyKey)).toBeUndefined();
  expect(await store.queue.get(other.idempotencyKey)).toMatchObject({ status: "quarantined" });
});

it("warns when the storage is low, and says offline records are refused when it is full", async () => {
  mockDisk.free = 100 * 1024 ** 2;
  await start();
  expect(screen.getByTestId("storage-warning")).toHaveTextContent(/presque pleine/);
  mockDisk.free = 10 * 1024 ** 2;
  await start();
  expect(screen.getByTestId("storage-warning")).toHaveTextContent(/sont refusées/);
});

it("warns when the phone's clock is more than 5 minutes off the server's", async () => {
  await start();
  const answer = (date: string) =>
    Promise.resolve({ headers: new Headers({ date }) } as unknown as Response);
  const at = (offsetMs: number) =>
    withClockCheck(
      () => answer("Wed, 30 Dec 2026 12:00:00 GMT"),
      () => Date.parse("2026-12-30T12:00:00Z") + offsetMs,
    )("http://server");
  await act(() => at(4 * 60_000));
  expect(screen.queryByTestId("clock-warning")).toBeNull();
  await act(() => at(-6 * 60_000));
  expect(screen.getByTestId("clock-warning")).toHaveTextContent(/fausse de plus de 5 minutes/);
  await act(() => at(0));
  expect(screen.queryByTestId("clock-warning")).toBeNull();
});

it("a capture during a cache refresh is not refused by the database lock", async () => {
  const { guardId, store } = await start();
  await Promise.all([
    store.cache.replacePresent([], Date.now()),
    store.capture.entry(entry("3333333.222.33"), { guardId }),
    store.cache.replaceBlocs([], Date.now()),
    store.queue.waiting(),
  ]);
  expect((await store.queue.waiting()).count).toBe(1);
});

describe("background task", () => {
  it("runs one pass when a guard is signed in, none otherwise", async () => {
    const { sync } = await openOfflineStore();
    const pass = jest.spyOn(sync, "sync");
    mockSecure.delete("session.token");
    expect(await syncInBackground()).toBe(1);
    expect(pass).not.toHaveBeenCalled();
    mockSecure.set("session.token", "t1");
    expect(await syncInBackground()).toBe(1);
    expect(pass).toHaveBeenCalledTimes(1);
    pass.mockRejectedValueOnce(new Error("database"));
    expect(await syncInBackground()).toBe(2);
    pass.mockRestore();
  });
});
