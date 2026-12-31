// 005:T016 — the 002 flows without network: entry, exit and call are written to the queue (with the
// photo file, capturedOffline = true, madeByGuardId) instead of the server; vehicles are recognised
// from the cache and the queue. Hooks and screens against the in-process contract mock; the queue
// on node:sqlite behind the SqlDriver, a fake photo store.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useRecordCall } from "../src/calls/hooks";
import { translator } from "../src/i18n";
import { OfflineKnowledge } from "../src/offline/cache/knowledge";
import { OfflineCache } from "../src/offline/cache/snapshots";
import { OfflineCapture } from "../src/offline/capture/capture";
import type { PhotoStore } from "../src/offline/capture/photoStore";
import { migrate } from "../src/offline/db/migrations";
import { OfflineQueue } from "../src/offline/db/queue";
import { OfflineModeProvider } from "../src/offline/OfflineContext";
import { EntryFlowScreen } from "../src/screens/entry/EntryFlowScreen";
import { ExitFlowScreen } from "../src/screens/exit/ExitFlowScreen";
import { PresentScreen } from "../src/screens/PresentScreen";
import { VehicleRecordScreen } from "../src/screens/VehicleRecordScreen";
import { SessionProvider } from "../src/session/SessionContext";
import { usePresentVisits, useVehicleRecord } from "../src/vehicles/hooks";
import { setupMock } from "./support/mockApi";
import { openTestDatabase, type TestDriver } from "./support/sqliteDriver";

jest.setTimeout(30_000);

type Mock = ReturnType<typeof setupMock>;
const PRESENT = "7654321.456.16"; // seeded, inside (Bloc 09 / Apt 41)
const NEW_PLATE = "5555555.123.16"; // unknown to the mock
const PHOTO = { uri: "file:///cache/photo.jpg", name: "photo.jpg", type: "image/jpeg" };

class FakePhotos implements PhotoStore {
  files = new Map<string, string>();
  save(sourceUri: string, key: string): Promise<string> {
    const stored = `documents/offline-photos/${key}.jpg`;
    this.files.set(stored, sourceUri);
    return Promise.resolve(stored);
  }
  remove(stored: string): Promise<void> {
    this.files.delete(stored);
    return Promise.resolve();
  }
}

let keys = 0;
const newKey = () => `00000000-0000-4000-a000-${String(++keys).padStart(12, "0")}`;

let db: TestDriver;
let queue: OfflineQueue;
let cache: OfflineCache;
let photos: FakePhotos;

beforeEach(async () => {
  db = openTestDatabase();
  await migrate(db);
  queue = new OfflineQueue(db);
  cache = new OfflineCache(db);
  photos = new FakePhotos();
});
afterEach(() => db.close());

/** Real timers: the mock answers through Fastify inject. */
async function waitFor(done: () => boolean) {
  for (let i = 0; i < 300 && !done(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  if (!done()) throw new Error("condition not reached");
}

async function signedIn(): Promise<{ mock: Mock; guardId: string }> {
  const mock = setupMock();
  await mock.store.load();
  const session = await mock.api.guardLogin({
    identifier: "g01",
    password: "Gardien01",
    deviceId: mock.store.getDeviceId(),
  });
  await mock.store.setToken(session.token);
  return { mock, guardId: session.guard!.id };
}

/** What the phone fetched while it still had a network: the vehicle and the present list. */
async function fillCache(mock: Mock) {
  const record = await mock.api.lookupVehicle({ plate: PRESENT });
  const present = await mock.api.listPresentVisits();
  await cache.saveVehicle(record, Date.now());
  await cache.replacePresent(present.items, Date.now());
}

function renderWithOffline(offline: boolean, mock: Mock, children: React.ReactNode) {
  const value = {
    offline,
    queue,
    capture: new OfflineCapture(queue, photos),
    knowledge: new OfflineKnowledge(cache, queue),
    sync: null,
  };
  return render(
    <SessionProvider store={mock.store} api={mock.api}>
      <I18nProvider translator={translator}>
        <OfflineModeProvider value={value}>{children}</OfflineModeProvider>
      </I18nProvider>
    </SessionProvider>,
  );
}

const stubCapture = ({
  onPhoto,
  onNoPhoto,
}: {
  onPhoto: (photo: typeof PHOTO) => void;
  onNoPhoto: () => void;
}) => (
  <View>
    <Pressable testID="stub-photo" onPress={() => onPhoto(PHOTO)}>
      <Text>photo</Text>
    </Pressable>
    <Pressable testID="stub-nophoto" onPress={onNoPhoto}>
      <Text>sans photo</Text>
    </Pressable>
  </View>
);

/** The session loads the guard right after mount; the flows queue only once it is there. */
const sessionReady = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

async function mountExit(offline: boolean, mock: Mock) {
  await renderWithOffline(
    offline,
    mock,
    <ExitFlowScreen newKey={newKey} onHome={jest.fn()} renderCapture={stubCapture as never} />,
  );
  await waitFor(() => screen.queryByTestId("stub-nophoto") !== null);
  await sessionReady();
}

async function mountEntry(offline: boolean, mock: Mock) {
  await renderWithOffline(
    offline,
    mock,
    <EntryFlowScreen newKey={newKey} onHome={jest.fn()} renderCapture={stubCapture as never} />,
  );
  await waitFor(() => screen.queryByTestId("stub-nophoto") !== null);
  await sessionReady();
}

async function validate(prefix: "entry" | "exit", plate: string, resolved: string[]) {
  await fireEvent.changeText(screen.getByTestId(`${prefix}-plate`), plate);
  await fireEvent.press(screen.getByTestId(`${prefix}-validate`));
  await waitFor(() => resolved.some((id) => screen.queryByTestId(id) !== null));
}

describe("exit without network", () => {
  it("recognises the vehicle from the cache and queues the exit with its photo", async () => {
    const { mock, guardId } = await signedIn();
    await fillCache(mock);
    await mountExit(true, mock);
    mock.setNetworkDown(true);

    await fireEvent.press(screen.getByTestId("stub-photo"));
    await validate("exit", PRESENT, ["exit-open-visit", "exit-no-open"]);
    expect(screen.getByTestId("exit-open-visit")).toHaveTextContent(/Bloc 09/);
    expect(screen.getByTestId("data-from")).toHaveTextContent(/données du .*peut-être dépassées/);

    await fireEvent.press(screen.getByTestId("exit-confirm"));
    await waitFor(() => screen.queryByTestId("exit-done-step") !== null);
    expect(screen.getByTestId("exit-done-queued")).toBeTruthy();

    const [item] = await queue.list("pending");
    expect(item).toMatchObject({ kind: "exit", status: "pending" });
    expect(item!.payload).toMatchObject({
      plate: PRESENT,
      capturedOffline: true,
      madeByGuardId: guardId,
      recordWithoutEntry: false,
    });
    expect(photos.files.get(item!.photoPath!)).toBe(PHOTO.uri);

    // Nothing reached the server: the visit is still open there.
    mock.setNetworkDown(false);
    expect((await mock.api.lookupVehicle({ plate: PRESENT })).openVisit).not.toBeNull();
  });

  it("queues the exit when the network drops during the send (same key, no error shown)", async () => {
    const { mock, guardId } = await signedIn();
    await mountExit(false, mock);

    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await validate("exit", PRESENT, ["exit-open-visit", "exit-no-open"]);
    mock.setNetworkDown(true); // the lookup worked; the send does not
    await fireEvent.press(screen.getByTestId("exit-confirm"));
    await waitFor(() => screen.queryByTestId("exit-done-step") !== null);

    expect(screen.getByTestId("exit-done-queued")).toBeTruthy();
    expect(screen.queryByTestId("exit-send-error")).toBeNull();
    const pending = await queue.list("pending");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.payload).toMatchObject({ madeByGuardId: guardId, capturedOffline: true });
    expect(pending[0]!.photoPath).toBeNull(); // « sans photo »
  });
});

describe("entry without network", () => {
  it("queues the entry of an unknown plate as a first visit, nothing sent", async () => {
    const { mock, guardId } = await signedIn();
    await fillCache(mock);
    await mountEntry(true, mock);
    mock.setNetworkDown(true);

    await fireEvent.press(screen.getByTestId("stub-photo"));
    await validate("entry", NEW_PLATE, ["entry-known", "entry-new"]);
    expect(screen.getByTestId("entry-new")).toBeTruthy(); // first visit (US5-3)
    await fireEvent.press(screen.getByTestId("entry-bloc-3"));
    await fireEvent.press(screen.getByTestId("entry-apartment-41"));
    await fireEvent.press(screen.getByTestId("entry-send"));
    await waitFor(() => screen.queryByTestId("entry-done-step") !== null);

    expect(screen.getByTestId("entry-done-queued")).toBeTruthy();
    expect(screen.getByTestId("entry-done-detail")).toHaveTextContent(/Bloc 03 · Apt 41/);
    const [item] = await queue.list("pending");
    expect(item).toMatchObject({ kind: "entry", status: "pending" });
    expect(item!.payload).toMatchObject({
      plate: NEW_PLATE,
      bloc: 3,
      apartment: 41,
      capturedOffline: true,
      madeByGuardId: guardId,
    });
    expect(photos.files.get(item!.photoPath!)).toBe(PHOTO.uri);

    mock.setNetworkDown(false);
    await expect(mock.api.lookupVehicle({ plate: NEW_PLATE })).rejects.toMatchObject({
      problem: { code: "VEHICLE_NOT_FOUND" },
    });
  });

  it("warns « déjà présent » for a plate this phone already queued an entry for", async () => {
    const { mock } = await signedIn();
    await mountEntry(true, mock);
    mock.setNetworkDown(true);

    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await validate("entry", NEW_PLATE, ["entry-known", "entry-new"]);
    await fireEvent.press(screen.getByTestId("entry-bloc-2"));
    await fireEvent.press(screen.getByTestId("entry-apartment-2"));
    await fireEvent.press(screen.getByTestId("entry-send"));
    await waitFor(() => screen.queryByTestId("entry-done-step") !== null);

    await fireEvent.press(screen.getByTestId("entry-another"));
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await validate("entry", NEW_PLATE, ["entry-already-present", "entry-known", "entry-new"]);

    expect(screen.getByTestId("entry-already-present")).toHaveTextContent(/Bloc 02 · Apt 02/);
    expect(screen.queryByTestId("entry-send")).toBeNull();
    expect(await queue.list("pending")).toHaveLength(1);
  });
});

describe("a network, but no server behind it", () => {
  it("still looks the plate up on the phone and queues the entry", async () => {
    const { mock } = await signedIn();
    await mountEntry(false, mock);
    mock.setNetworkDown(true); // NetInfo sees a network: `offline` stays false
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await validate("entry", NEW_PLATE, ["entry-new", "entry-lookup-error"]);
    expect(screen.queryByTestId("entry-lookup-error")).toBeNull();
    await fireEvent.press(screen.getByTestId("entry-bloc-2"));
    await fireEvent.press(screen.getByTestId("entry-apartment-2"));
    await fireEvent.press(screen.getByTestId("entry-send"));
    await waitFor(() => screen.queryByTestId("entry-done-queued") !== null);
    expect(await queue.list("pending")).toHaveLength(1);
  });

  it("recognises a vehicle inside at the exit", async () => {
    const { mock } = await signedIn();
    await fillCache(mock);
    await mountExit(false, mock);
    mock.setNetworkDown(true);
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await validate("exit", PRESENT, ["exit-open-visit", "exit-no-open", "exit-lookup-error"]);
    expect(screen.getByTestId("exit-open-visit")).toHaveTextContent(/Bloc 09/);
  });
});

describe("call without network", () => {
  function Harness() {
    const call = useRecordCall(newKey);
    return (
      <View>
        <Pressable testID="record" onPress={() => void call.record({ bloc: 5, reason: "Test" })}>
          <Text>enregistrer</Text>
        </Pressable>
        <Text testID="state">{`${call.status}|${String(call.queued)}`}</Text>
      </View>
    );
  }

  it("queues the call when offline", async () => {
    const { mock, guardId } = await signedIn();
    await renderWithOffline(true, mock, <Harness />);
    await sessionReady();
    mock.setNetworkDown(true);

    await fireEvent.press(screen.getByTestId("record"));
    await waitFor(() => screen.getByTestId("state").props.children === "saved|true");

    const [item] = await queue.list("pending");
    expect(item).toMatchObject({ kind: "call", photoPath: null });
    expect(item!.payload).toMatchObject({ bloc: 5, capturedOffline: true, madeByGuardId: guardId });
  });

  it("queues the call when the network drops while saving", async () => {
    const { mock } = await signedIn();
    await renderWithOffline(false, mock, <Harness />);
    await sessionReady();
    mock.setNetworkDown(true);

    await fireEvent.press(screen.getByTestId("record"));
    await waitFor(() => screen.getByTestId("state").props.children === "saved|true");
    expect(await queue.list("pending")).toHaveLength(1);
  });

  it("online and reachable, the call goes to the server and the queue stays empty", async () => {
    const { mock } = await signedIn();
    await renderWithOffline(false, mock, <Harness />);
    await sessionReady();

    await fireEvent.press(screen.getByTestId("record"));
    await waitFor(() => screen.getByTestId("state").props.children === "saved|false");
    expect(await queue.list("pending")).toHaveLength(0);
  });
});

describe("« Véhicules présents » and the vehicle record without the server", () => {
  function Present() {
    const { reload, ...state } = usePresentVisits();
    useEffect(() => void reload(), [reload]);
    return <PresentScreen {...state} />;
  }
  function Record({ plate }: { plate: string }) {
    return <VehicleRecordScreen plate={plate} state={useVehicleRecord(plate).state} />;
  }

  /** Opens the screens once the session is there, as a guard does. */
  function Opened({ children }: { children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return open ? children : <Pressable testID="open" onPress={() => setOpen(true)} />;
  }
  const openWithoutNetwork = async (mock: Mock) => {
    await sessionReady();
    mock.setNetworkDown(true);
    await fireEvent.press(screen.getByTestId("open"));
  };

  it.each([true, false])("shows the phone's data and its time (offline: %s)", async (offline) => {
    const { mock } = await signedIn();
    await fillCache(mock);
    await renderWithOffline(
      offline,
      mock,
      <Opened>
        <Present />
        <Record plate={PRESENT} />
      </Opened>,
    );
    await openWithoutNetwork(mock);
    await waitFor(() => screen.queryAllByTestId("data-from").length === 2);
    expect(screen.getByTestId(`present-${PRESENT}`)).toHaveTextContent(/Bloc 09/);
    expect(screen.getByTestId("vehicle-status")).toBeTruthy();
    expect(screen.queryByTestId("present-error")).toBeNull();
  });

  it("keeps the error for a plate this phone never saw", async () => {
    const { mock } = await signedIn();
    await renderWithOffline(
      true,
      mock,
      <Opened>
        <Record plate={NEW_PLATE} />
      </Opened>,
    );
    await openWithoutNetwork(mock);
    await waitFor(() => screen.queryByTestId("vehicle-error") !== null);
    expect(screen.queryByTestId("vehicle-not-found")).toBeNull();
  });
});
