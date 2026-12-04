// 002:T022 — exit flow against the in-process contract mock (US2; FR-013–FR-015).
// The camera step is a stub: the flow starts from « photo prise » or « sans photo ».
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { Pressable, Text, View } from "react-native";

import { translator } from "../src/i18n";
import { ExitFlowScreen } from "../src/screens/exit/ExitFlowScreen";
import { SessionProvider } from "../src/session/SessionContext";
import { setupMock } from "./support/mockApi";

jest.setTimeout(30_000);

type Mock = ReturnType<typeof setupMock>;
const KNOWN = "1234567.123.16"; // seeded, exited
const PRESENT = "7654321.456.16"; // seeded, inside (Bloc 09 / Apt 41)
const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])], {
  type: "image/jpeg",
});

let keys = 0;
const newKey = () => `00000000-0000-4000-9000-${String(++keys).padStart(12, "0")}`;

async function start(): Promise<{ mock: Mock; onHome: jest.Mock }> {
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
        <ExitFlowScreen
          newKey={newKey}
          onHome={onHome}
          renderCapture={({ onPhoto, onNoPhoto }) => (
            <View>
              <Pressable testID="stub-photo" onPress={() => onPhoto(JPEG)}>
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
  await fireEvent.changeText(screen.getByTestId("exit-plate"), plate);
  await fireEvent.press(screen.getByTestId("exit-validate"));
  await waitFor(
    () =>
      screen.queryByTestId("exit-open-visit") !== null ||
      screen.queryByTestId("exit-no-open") !== null ||
      screen.queryByTestId("exit-lookup-error") !== null,
  );
}

/** Presses and waits for the answer: recorded, an error, or (for « Sortie ») the warning. */
async function press(testID: string) {
  const warningBefore = screen.queryByTestId("exit-no-open") !== null;
  await fireEvent.press(screen.getByTestId(testID));
  await waitFor(
    () =>
      screen.queryByTestId("exit-done-step") !== null ||
      screen.queryByTestId("exit-send-error") !== null ||
      (!warningBefore && screen.queryByTestId("exit-no-open") !== null),
  );
}

describe("exit of a vehicle inside (US2-1 to US2-3)", () => {
  it("shows the open visit, then closes it with the exit photo and the guard", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-photo"));
    expect(screen.getByTestId("exit-validate")).toBeDisabled(); // FR-003
    await typeAndValidate("7654321 456 16");
    expect(screen.getByTestId("exit-plate-validated")).toHaveTextContent(PRESENT);
    expect(screen.getByTestId("exit-open-visit")).toHaveTextContent(
      /Bloc 09 · Apt 41 — entré par g01/,
    );

    await press("exit-confirm");
    expect(screen.getByTestId("exit-done-detail")).toHaveTextContent(
      `${PRESENT} · Bloc 09 · Apt 41`,
    );
    const record = await mock.api.lookupVehicle({ plate: PRESENT });
    expect(record.status).toBe("exited");
    expect(record.history[0]?.exit).toMatchObject({
      hasPhoto: true,
      withoutPhoto: false,
      guard: { identifier: "g01" },
    });
    const present = await mock.api.listPresentVisits();
    expect(present.items.map((v) => v.plate)).not.toContain(PRESENT); // US2-3
  });

  it("records an exit « sans photo », flagged", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(PRESENT);
    await press("exit-confirm");
    const record = await mock.api.lookupVehicle({ plate: PRESENT });
    expect(record.history[0]?.exit).toMatchObject({ withoutPhoto: true, hasPhoto: false });
  });

  it("keeps the same key on retry after a network error: closed once", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(PRESENT);
    mock.setNetworkDown(true);
    await press("exit-confirm");
    expect(screen.getByTestId("exit-send-error")).toHaveTextContent(
      "Serveur injoignable. Vérifiez la connexion.",
    );
    mock.setNetworkDown(false);
    await press("exit-confirm");
    expect(screen.getByTestId("exit-done-detail")).toBeOnTheScreen();
  });
});

describe("no open visit (US2-4, US2-5)", () => {
  it("warns for a vehicle that left, then records a « sortie sans entrée »", async () => {
    const { mock } = await start();
    const visitsBefore = JSON.stringify(mock.visits.visits);
    await fireEvent.press(screen.getByTestId("stub-photo"));
    await typeAndValidate(KNOWN);
    expect(screen.getByTestId("exit-no-open")).toHaveTextContent(/n'est pas à l'intérieur/);
    expect(screen.getByText("Historique (3)")).toBeOnTheScreen();

    await press("exit-without-entry");
    expect(screen.getByTestId("exit-done-without-entry")).toBeOnTheScreen();
    expect(mock.visits.exitWithoutEntry).toHaveLength(1);
    expect(JSON.stringify(mock.visits.visits)).toBe(visitsBefore); // no visit opened or closed
  });

  it("warns for a plate never seen; cancelling records nothing", async () => {
    const { mock, onHome } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate("5555555.666.77");
    expect(screen.getByTestId("exit-no-open")).toHaveTextContent(/jamais été enregistré/);
    await fireEvent.press(screen.getByTestId("exit-cancel"));
    expect(onHome).toHaveBeenCalled();
    expect(mock.visits.exitWithoutEntry).toHaveLength(0);
  });

  it("warns when another guard recorded the exit meanwhile", async () => {
    const { mock } = await start();
    await fireEvent.press(screen.getByTestId("stub-nophoto"));
    await typeAndValidate(PRESENT);
    await mock.api.registerExit({
      data: {
        idempotencyKey: "99999999-0000-4000-9000-000000000001",
        capturedAt: new Date().toISOString(),
        capturedOffline: false,
        sentAt: new Date().toISOString(),
        plate: PRESENT,
        plateNonStandardConfirmed: false,
        withoutPhoto: true,
        recordWithoutEntry: false,
      },
    });
    await press("exit-confirm");
    expect(screen.getByTestId("exit-no-open")).toBeOnTheScreen();
    expect(mock.visits.exitWithoutEntry).toHaveLength(0);
  });
});
