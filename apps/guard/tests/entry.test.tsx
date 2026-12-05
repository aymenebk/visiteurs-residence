// 002:T020 — entry flow against the in-process contract mock (US1, US3; FR-002–FR-012).
// The camera step is a stub: the flow starts from « photo prise » or « sans photo ».
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { Pressable, Text, View } from "react-native";

import { translator } from "../src/i18n";
import type { PlateReading } from "../src/ocr/readPlate";
import { EntryFlowScreen } from "../src/screens/entry/EntryFlowScreen";
import { SessionProvider } from "../src/session/SessionContext";
import { setupMock } from "./support/mockApi";

jest.setTimeout(30_000);

type Mock = ReturnType<typeof setupMock>;
const KNOWN = "1234567.123.16";
const PRESENT = "7654321.456.16";
const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])], {
  type: "image/jpeg",
});

let keys = 0;
const newKey = () => `00000000-0000-4000-8000-${String(++keys).padStart(12, "0")}`;

/** `reading`: the OCR result the stub camera hands over with the photo (T019, T020). */
async function start(
  reading?: () => Promise<PlateReading | null>,
): Promise<{ mock: Mock; onHome: jest.Mock }> {
  const mock = setupMock();
  await mock.store.load();
  const session = await mock.api.guardLogin({
    identifier: "g01",
    password: "Gardien01",
    deviceId: mock.store.getDeviceId(),
  });
  await mock.store.setToken(session.token);
  const onHome = jest.fn();
  await render(
    <SessionProvider store={mock.store} api={mock.api}>
      <I18nProvider translator={translator}>
        <EntryFlowScreen
          newKey={newKey}
          onHome={onHome}
          renderCapture={({ onPhoto, onNoPhoto }) => (
            <View>
              <Pressable testID="stub-photo" onPress={() => onPhoto(JPEG, reading?.())}>
                <Text>photo</Text>
              </Pressable>
              <Pressable testID="stub-nophoto" onPress={onNoPhoto}>
                <Text>sans photo</Text>
              </Pressable>
            </View>
          )}
        />
      </I18nProvider>
    </SessionProvider>,
  );
  await waitFor(() => screen.queryByTestId("stub-nophoto") !== null);
  return { mock, onHome };
}

/** Real timers: the mock answers through Fastify inject. */
async function waitFor(done: () => boolean) {
  for (let i = 0; i < 300 && !done(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  if (!done()) throw new Error("condition not reached");
}

async function typeAndValidate(plate: string) {
  await fireEvent.changeText(screen.getByTestId("entry-plate"), plate);
  await fireEvent.press(screen.getByTestId("entry-validate"));
  await waitFor(
    () =>
      screen.queryByTestId("entry-known") !== null ||
      screen.queryByTestId("entry-new") !== null ||
      screen.queryByTestId("entry-lookup-error") !== null,
  );
}

async function send() {
  await fireEvent.press(screen.getByTestId("entry-send"));
  await waitFor(
    () =>
      screen.queryByTestId("entry-done-step") !== null ||
      screen.queryByTestId("entry-send-error") !== null,
  );
}

const selected = (testID: string) =>
  (screen.getByTestId(testID).props as { accessibilityState?: { selected?: boolean } })
    .accessibilityState?.selected;

describe("entry of a known vehicle (US3)", () => {
  it("validates the typed plate, prefills the last destination and records the entry", async () => {
    const { mock } = await start();
    const vehiclesBefore = mock.visits.vehicles.size;
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    expect(screen.getByTestId("entry-flag-nophoto")).toBeOnTheScreen();
    expect(screen.getByTestId("entry-validate")).toBeDisabled(); // FR-003

    await typeAndValidate(" 1234567 123-16 ");
    expect(screen.getByTestId("entry-plate-validated")).toHaveTextContent(KNOWN);
    expect(screen.getByTestId("entry-known")).toBeOnTheScreen();
    expect(selected("entry-bloc-5")).toBe(true);
    expect(selected("entry-apartment-12")).toBe(true);
    expect(screen.getByText("Historique (3)")).toBeOnTheScreen();

    await send();
    expect(screen.getByTestId("entry-done-detail")).toHaveTextContent(
      `${KNOWN} · Bloc 05 · Apt 12`,
    );
    expect(mock.visits.vehicles.size).toBe(vehiclesBefore); // US3-3: no second vehicle
    const record = await mock.api.lookupVehicle({ plate: KNOWN });
    expect(record.status).toBe("present"); // US1-5
    expect(record.openVisit?.entry).toMatchObject({ withoutPhoto: true, hasPhoto: false });
  });

  it("uses a changed destination for the new visit only (US3-2)", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(KNOWN);
    await fireEvent.press(screen.getByTestId("entry-bloc-7"));
    await fireEvent.press(screen.getByTestId("entry-apartment-3"));
    await send();
    const record = await mock.api.lookupVehicle({ plate: KNOWN });
    expect(record.openVisit).toMatchObject({ bloc: 7, apartment: 3 });
    expect(record.history.slice(1).every((v) => v.bloc !== 7)).toBe(true);
  });
});

describe("entry of a first visit (US1)", () => {
  it("requires Bloc and Apartment, then records the visit with the photo", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await typeAndValidate("1111111.222.33");
    expect(screen.getByTestId("entry-new")).toBeOnTheScreen();
    expect(screen.getByTestId("entry-send")).toBeDisabled(); // FR-007
    await fireEvent.press(screen.getByTestId("entry-bloc-3"));
    expect(screen.getByTestId("entry-send")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("entry-apartment-41"));
    await send();
    expect(screen.getByTestId("entry-done-step")).toBeOnTheScreen();
    const record = await mock.api.lookupVehicle({ plate: "1111111.222.33" });
    expect(record.openVisit).toMatchObject({ bloc: 3, apartment: 41 });
    expect(record.openVisit?.entry).toMatchObject({ hasPhoto: true, withoutPhoto: false });
    expect(record.openVisit?.entry.guard.identifier).toBe("g01");
  });

  it("needs an explicit confirmation for a non-standard plate, then flags it (FR-004)", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await fireEvent.changeText(screen.getByTestId("entry-plate"), "AB-123-CD");
    expect(screen.getByTestId("entry-validate")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("entry-plate-confirm"));
    await fireEvent.press(screen.getByTestId("entry-validate"));
    await waitFor(() => screen.queryByTestId("entry-new") !== null);
    expect(screen.getByTestId("entry-flag-nonstandard")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("entry-bloc-1"));
    await fireEvent.press(screen.getByTestId("entry-apartment-1"));
    await send();
    const record = await mock.api.lookupVehicle({ plate: "AB.123.CD" });
    expect(record.plateNonStandard).toBe(true);
  });
});

describe("plate read on the photo (T019, T020)", () => {
  const plateValue = () => (screen.getByTestId("entry-plate").props as { value: string }).value;
  const hint = () => screen.getByTestId("entry-plate-hint").props.children as string;

  it("prefills the plate ML Kit read; nothing is looked up before the guard validates", async () => {
    const { mock } = await start(() =>
      Promise.resolve({ plate: KNOWN, standard: true, source: "read" }),
    );
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await waitFor(() => screen.queryByTestId("entry-plate") !== null && plateValue() === KNOWN);
    expect(hint()).toBe("Vérifiez la plaque, corrigez-la si besoin, puis validez.");
    expect(screen.queryByTestId("entry-known")).toBeNull();
    await fireEvent.press(screen.getByTestId("entry-validate"));
    await waitFor(() => screen.queryByTestId("entry-known") !== null);
    await send();
    const record = await mock.api.lookupVehicle({ plate: KNOWN });
    expect(record.openVisit?.entry).toMatchObject({ hasPhoto: true, withoutPhoto: false });
  });

  it("says when the plate is only a suggestion", async () => {
    await start(() => Promise.resolve({ plate: KNOWN, standard: true, source: "suggested" }));
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await waitFor(() => screen.queryByTestId("entry-plate") !== null && plateValue() === KNOWN);
    expect(hint()).toMatch(/vérifiez chaque chiffre/);
  });

  it("leaves the field empty when nothing was read", async () => {
    await start(() => Promise.resolve(null));
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await waitFor(() => screen.queryByTestId("entry-plate") !== null && /non lue/.test(hint()));
    expect(plateValue()).toBe("");
  });

  it("keeps what the guard typed before ML Kit answered", async () => {
    let answer: (r: PlateReading) => void = () => undefined;
    await start(() => new Promise<PlateReading>((resolve) => (answer = resolve)));
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await waitFor(() => screen.queryByTestId("entry-plate") !== null);
    expect(hint()).toBe("Lecture de la plaque…");
    await fireEvent.changeText(screen.getByTestId("entry-plate"), PRESENT);
    await act(() => Promise.resolve(answer({ plate: KNOWN, standard: true, source: "read" })));
    expect(plateValue()).toBe(PRESENT);
  });
});

describe("errors", () => {
  it("keeps the same key on retry after a network error: one visit only", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate("2222222.333.44");
    await fireEvent.press(screen.getByTestId("entry-bloc-2"));
    await fireEvent.press(screen.getByTestId("entry-apartment-2"));
    mock.setNetworkDown(true);
    await send();
    expect(screen.getByTestId("entry-send-error")).toHaveTextContent(
      "Serveur injoignable. Vérifiez la connexion.",
    );
    mock.setNetworkDown(false);
    await send();
    expect(screen.getByTestId("entry-done-step")).toBeOnTheScreen();
    const vehicle = mock.visits.vehicles.get("2222222.333.44");
    expect(mock.visits.visits.filter((v) => v.vehicleId === vehicle?.id)).toHaveLength(1);
  });

  it("starts a new entry or goes home after recording", async () => {
    const { onHome } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(KNOWN);
    await send();
    await fireEvent.press(screen.getByTestId("entry-another"));
    expect(screen.getByTestId("stub-photo")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate("3333333.444.55");
    await fireEvent.press(screen.getByTestId("entry-bloc-4"));
    await fireEvent.press(screen.getByTestId("entry-apartment-4"));
    await send();
    await fireEvent.press(screen.getByTestId("entry-home"));
    expect(onHome).toHaveBeenCalled();
  });
});

describe("« Déjà présent » (T021, US4)", () => {
  const openVisits = (mock: Mock, plate: string) => {
    const vehicle = mock.visits.vehicles.get(plate);
    return mock.visits.visits.filter((v) => v.vehicleId === vehicle?.id && v.exit === null);
  };

  it("warns, then closes the old visit with the new entry (US4-1, US4-2, US4-4)", async () => {
    const { mock } = await start();
    const [old] = openVisits(mock, PRESENT);
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(PRESENT);
    expect(screen.getByTestId("entry-already-present")).toHaveTextContent(/Bloc 09 · Apt 41/);
    expect(screen.queryByTestId("entry-send")).toBeNull();

    await fireEvent.press(screen.getByTestId("entry-close-previous"));
    expect(screen.getByTestId("entry-closing-previous")).toBeOnTheScreen();
    expect(selected("entry-bloc-9")).toBe(true);
    await send();
    expect(screen.getByTestId("entry-done-step")).toBeOnTheScreen();

    const open = openVisits(mock, PRESENT);
    expect(open).toHaveLength(1); // never two open visits
    expect(open[0]?.id).not.toBe(old?.id);
    const record = await mock.api.lookupVehicle({ plate: PRESENT });
    const closed = record.history.find((v) => v.id === old?.id);
    expect(closed?.closedOnReentry).toBe(true);
    expect(closed?.exit).toMatchObject({ hasPhoto: false, guard: { identifier: "g01" } });
  });

  it("records nothing when the guard declines (US4-3)", async () => {
    const { mock, onHome } = await start();
    const visitsBefore = mock.visits.visits.length;
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(PRESENT);
    await fireEvent.press(screen.getByTestId("entry-cancel"));
    expect(onHome).toHaveBeenCalled();
    expect(mock.visits.visits).toHaveLength(visitsBefore);
  });

  it("shows the same warning when another guard entered the vehicle meanwhile (409)", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate("4444444.555.66");
    await fireEvent.press(screen.getByTestId("entry-bloc-6"));
    await fireEvent.press(screen.getByTestId("entry-apartment-6"));
    // Another guard records the same vehicle before this one sends.
    await mock.api.registerEntry({
      data: {
        idempotencyKey: "99999999-0000-4000-8000-000000000001",
        capturedAt: new Date().toISOString(),
        capturedOffline: false,
        sentAt: new Date().toISOString(),
        plate: "4444444.555.66",
        plateNonStandardConfirmed: false,
        bloc: 8,
        apartment: 8,
        withoutPhoto: true,
        closePreviousOpenVisit: false,
      },
    });
    await fireEvent.press(screen.getByTestId("entry-send"));
    await waitFor(() => screen.queryByTestId("entry-already-present") !== null);
    expect(screen.getByTestId("entry-already-present")).toHaveTextContent(/Bloc 08 · Apt 08/);
    await fireEvent.press(screen.getByTestId("entry-close-previous"));
    await send();
    expect(screen.getByTestId("entry-done-detail")).toHaveTextContent(/Bloc 06 · Apt 06/);
    expect(openVisits(mock, "4444444.555.66")).toHaveLength(1);
  });
});
