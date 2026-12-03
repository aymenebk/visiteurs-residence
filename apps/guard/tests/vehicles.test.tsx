// 002:T023 — vehicle lookup by typing, vehicle record and present list. Screens with props; data
// hooks against the in-process contract mock (seeded plates of rules-and-errors.md).
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { PresentVisits, Visit } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import type { ReactElement } from "react";

import { translator } from "../src/i18n";
import { LookupScreen } from "../src/screens/LookupScreen";
import { PresentScreen } from "../src/screens/PresentScreen";
import { VehicleRecordScreen } from "../src/screens/VehicleRecordScreen";
import { SessionProvider } from "../src/session/SessionContext";
import { formatDateTime } from "../src/vehicles/format";
import { usePresentVisits, useVehicleRecord, type RecordState } from "../src/vehicles/hooks";
import { setupMock } from "./support/mockApi";

jest.setTimeout(20_000);

const withI18n = (ui: ReactElement) =>
  render(<I18nProvider translator={translator}>{ui}</I18nProvider>);

const guard = (identifier: string) => ({ id: `id-${identifier}`, identifier });
const visit = (over: Partial<Visit> = {}): Visit => ({
  id: "v1",
  vehicleId: "veh1",
  plate: "1234567.123.16",
  plateNonStandard: false,
  bloc: 5,
  apartment: 12,
  entry: {
    at: "2026-12-01T08:05:00.000Z",
    guard: guard("g01"),
    offline: false,
    withoutPhoto: false,
    hasPhoto: true,
  },
  exit: null,
  closedOnReentry: false,
  ...over,
});

describe("LookupScreen", () => {
  it("normalizes the typed plate and searches only once validated (FR-003)", async () => {
    const onSubmit = jest.fn();
    await withI18n(<LookupScreen onSubmit={onSubmit} />);
    expect(screen.getByTestId("lookup-submit")).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId("lookup-plate"), " 1234567 123-16 ");
    expect(screen.getByText("Plaque recherchée : 1234567.123.16")).toBeOnTheScreen();
    expect(onSubmit).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("lookup-submit"));
    expect(onSubmit).toHaveBeenCalledWith("1234567.123.16");
  });

  it("says when the plate is not in the standard format", async () => {
    await withI18n(<LookupScreen />);
    await fireEvent.changeText(screen.getByTestId("lookup-plate"), "AB-123-CD");
    expect(screen.getByTestId("lookup-normalized")).toHaveTextContent(/Format non standard/);
  });
});

describe("VehicleRecordScreen (US5-1, US5-2)", () => {
  const exited = visit({
    id: "old",
    entry: {
      ...visit().entry,
      at: "2026-11-20T09:00:00.000Z",
      withoutPhoto: true,
      hasPhoto: false,
    },
    exit: {
      at: "2026-11-20T11:00:00.000Z",
      guard: guard("g02"),
      offline: true,
      withoutPhoto: false,
      hasPhoto: true,
    },
    closedOnReentry: true,
  });
  const loaded: RecordState = {
    status: "loaded",
    record: {
      vehicleId: "veh1",
      plate: "1234567.123.16",
      plateNonStandard: true,
      status: "present",
      lastDestination: { bloc: 5, apartment: 12 },
      openVisit: visit(),
      history: [visit(), exited],
    },
  };

  it("shows plate, status, last Bloc/Apartment and flags", async () => {
    await withI18n(<VehicleRecordScreen plate="1234567.123.16" state={loaded} />);
    expect(screen.getByTestId("vehicle-plate")).toHaveTextContent("1234567.123.16");
    expect(screen.getByTestId("vehicle-status")).toHaveTextContent("Présent");
    expect(screen.getByTestId("vehicle-nonstandard")).toHaveTextContent("Plaque non standard");
    expect(screen.getByTestId("vehicle-last-destination")).toHaveTextContent(
      "Dernière destination : Bloc 05 · Apt 12",
    );
    expect(screen.getByText("Historique (2)")).toBeOnTheScreen();
  });

  it("shows each movement with its guard and flags (FR-016)", async () => {
    await withI18n(<VehicleRecordScreen plate="1234567.123.16" state={loaded} />);
    expect(screen.getByText("Toujours présent")).toBeOnTheScreen();
    const old = screen.getByTestId("history-old");
    expect(old).toHaveTextContent(
      new RegExp(`Entrée : ${formatDateTime("2026-11-20T09:00:00.000Z")} — g01 · sans photo`),
    );
    expect(old).toHaveTextContent(
      new RegExp(`Sortie : ${formatDateTime("2026-11-20T11:00:00.000Z")} — g02 · hors ligne`),
    );
    expect(old).toHaveTextContent(/Clôturée à la nouvelle entrée/);
  });

  it("says an unknown vehicle is not registered (US5-2)", async () => {
    await withI18n(<VehicleRecordScreen plate="9999999.999.99" state={{ status: "notFound" }} />);
    expect(screen.getByTestId("vehicle-not-found")).toHaveTextContent(
      "Véhicule non enregistré : 9999999.999.99",
    );
  });

  it("offers a retry after an error", async () => {
    const onRetry = jest.fn();
    await withI18n(
      <VehicleRecordScreen
        plate="x"
        state={{ status: "error", message: "Serveur injoignable." }}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("vehicle-error")).toHaveTextContent("Serveur injoignable.");
    await fireEvent.press(screen.getByText("Réessayer"));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("PresentScreen (US5-3)", () => {
  const data: PresentVisits = {
    count: 2,
    items: [visit(), visit({ id: "v2", plate: "7654321.456.16", bloc: 9, apartment: 41 })],
  };

  it("lists the vehicles inside with their count and opens a record", async () => {
    const onOpen = jest.fn();
    await withI18n(<PresentScreen data={data} loading={false} message={null} onOpen={onOpen} />);
    expect(screen.getByTestId("present-count")).toHaveTextContent("2 véhicule(s) présent(s)");
    expect(screen.getByTestId("present-7654321.456.16")).toHaveTextContent(/Bloc 09 · Apt 41/);
    await fireEvent.press(screen.getByTestId("present-7654321.456.16"));
    expect(onOpen).toHaveBeenCalledWith("7654321.456.16");
  });

  it("says when nobody is inside", async () => {
    await withI18n(<PresentScreen data={{ count: 0, items: [] }} loading={false} message={null} />);
    expect(screen.getByTestId("present-empty")).toHaveTextContent("Aucun véhicule présent.");
  });
});

describe("data hooks against the mock", () => {
  let record: RecordState;
  let present: ReturnType<typeof usePresentVisits>;

  function RecordProbe({ plate }: { plate: string }) {
    record = useVehicleRecord(plate).state;
    return null;
  }
  function PresentProbe() {
    present = usePresentVisits();
    return null;
  }

  async function signedIn() {
    const mock = setupMock();
    await mock.store.load();
    const session = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(session.token);
    return mock;
  }

  async function until(done: () => boolean) {
    for (let i = 0; i < 200 && !done(); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
  }

  async function renderProbe(mock: Awaited<ReturnType<typeof signedIn>>, ui: ReactElement) {
    await render(
      <SessionProvider store={mock.store} api={mock.api}>
        {ui}
      </SessionProvider>,
    );
  }

  it("loads the seeded known vehicle with its 3 past visits", async () => {
    await renderProbe(await signedIn(), <RecordProbe plate="1234567.123.16" />);
    await until(() => record.status !== "loading");
    expect(record.status).toBe("loaded");
    if (record.status !== "loaded") return;
    expect(record.record.status).toBe("exited");
    expect(record.record.lastDestination).toEqual({ bloc: 5, apartment: 12 });
    expect(record.record.history).toHaveLength(3);
  });

  it("reports an unknown plate as not found", async () => {
    await renderProbe(await signedIn(), <RecordProbe plate="1111111.111.11" />);
    await until(() => record.status !== "loading");
    expect(record).toEqual({ status: "notFound" });
  });

  it("reports a network failure in French", async () => {
    const mock = await signedIn();
    await renderProbe(mock, <PresentProbe />);
    await until(() => !present.loading);
    mock.setNetworkDown(true);
    await act(() => present.reload());
    expect(present.message).toBe("Serveur injoignable. Vérifiez la connexion.");
  });

  it("lists the vehicle seeded inside (Bloc 09 / Apt 41)", async () => {
    await renderProbe(await signedIn(), <PresentProbe />);
    await act(() => present.reload());
    expect(present.data?.count).toBe(1);
    expect(present.data?.items[0]).toMatchObject({
      plate: "7654321.456.16",
      bloc: 9,
      apartment: 41,
    });
  });
});
