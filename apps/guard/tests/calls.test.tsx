// 002:T024 — call a Bloc representative: Bloc list, call screen, call recorded once (FR-018,
// FR-019, FR-021). Screens with props; hooks against the in-process contract mock.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { Bloc } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import type { ReactElement } from "react";

import { useBlocs, useRecordCall, type CallStatus } from "../src/calls/hooks";
import { translator } from "../src/i18n";
import { BlocListScreen } from "../src/screens/BlocListScreen";
import { CallScreen, type CallScreenProps } from "../src/screens/CallScreen";
import { SessionProvider } from "../src/session/SessionContext";
import { setupMock } from "./support/mockApi";

jest.setTimeout(20_000);

const withI18n = (ui: ReactElement) =>
  render(<I18nProvider translator={translator}>{ui}</I18nProvider>);

const bloc5: Bloc = {
  number: 5,
  representativeName: "Mme Benali",
  representativePhone: "0550 00 00 05",
};
const bloc6: Bloc = { number: 6, representativeName: null, representativePhone: null };

describe("BlocListScreen", () => {
  it("lists the Blocs with their representative and opens one", async () => {
    const onOpen = jest.fn();
    await withI18n(
      <BlocListScreen blocs={[bloc5, bloc6]} loading={false} message={null} onOpen={onOpen} />,
    );
    expect(screen.getByTestId("bloc-5")).toHaveTextContent(/Bloc 05.*Mme Benali/);
    expect(screen.getByTestId("bloc-6")).toHaveTextContent(/Aucun représentant enregistré/);
    await fireEvent.press(screen.getByTestId("bloc-6"));
    expect(onOpen).toHaveBeenCalledWith(6);
  });
});

describe("CallScreen", () => {
  const props = (over: Partial<CallScreenProps> = {}): CallScreenProps => ({
    blocNumber: 5,
    bloc: bloc5,
    loading: false,
    loadMessage: null,
    reason: "",
    onReasonChange: jest.fn(),
    onCallStarted: jest.fn(),
    callStatus: "idle",
    callMessage: null,
    onRetry: jest.fn(),
    openUrl: jest.fn(() => Promise.resolve()),
    ...over,
  });

  it("shows the representative and the vehicle, then dials the number just fetched", async () => {
    const p = props({ plate: "1234567.123.16" });
    await withI18n(<CallScreen {...p} />);
    expect(screen.getByTestId("call-representative")).toHaveTextContent(
      "Représentant : Mme Benali",
    );
    expect(screen.getByTestId("call-plate")).toHaveTextContent("Véhicule : 1234567.123.16");
    await fireEvent.press(screen.getByTestId("call-button"));
    expect(p.openUrl).toHaveBeenCalledWith("tel:0550000005");
    expect(p.onCallStarted).toHaveBeenCalled();
  });

  it("says « aucun numéro disponible » for a Bloc without representative (edge case)", async () => {
    await withI18n(<CallScreen {...props({ blocNumber: 6, bloc: bloc6 })} />);
    expect(screen.getByTestId("call-button-unavailable")).toHaveTextContent(
      "Aucun numéro disponible pour ce bloc",
    );
    expect(screen.queryByTestId("call-button")).toBeNull();
    expect(screen.queryByTestId("call-reason")).toBeNull();
  });

  it("offers an optional reason, typed or picked, before calling (FR-019)", async () => {
    const p = props();
    await withI18n(<CallScreen {...p} />);
    await fireEvent.press(screen.getByTestId("call-reason-delivery"));
    expect(p.onReasonChange).toHaveBeenLastCalledWith("Livraison");
    await fireEvent.changeText(screen.getByTestId("call-reason"), "x".repeat(250));
    expect(p.onReasonChange).toHaveBeenLastCalledWith("x".repeat(200));
  });

  it("confirms the call was recorded", async () => {
    await withI18n(<CallScreen {...props({ callStatus: "saved" })} />);
    expect(screen.getByTestId("call-saved")).toHaveTextContent("Appel enregistré.");
  });

  it("offers a retry when the call could not be recorded", async () => {
    const onRetry = jest.fn();
    await withI18n(
      <CallScreen
        {...props({ callStatus: "error", callMessage: "Serveur injoignable.", onRetry })}
      />,
    );
    expect(screen.getByTestId("call-save-error")).toHaveTextContent(
      "L'appel n'a pas été enregistré. Serveur injoignable.",
    );
    await fireEvent.press(screen.getByTestId("call-retry"));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("hooks against the mock", () => {
  type Mock = ReturnType<typeof setupMock>;
  let blocs: ReturnType<typeof useBlocs>;
  let call: { status: CallStatus; message: string | null } & ReturnType<typeof useRecordCall>;
  let keys = 0;
  beforeEach(() => {
    (blocs as unknown) = undefined;
  });

  function Probe() {
    blocs = useBlocs();
    call = useRecordCall(() => `00000000-0000-4000-8000-00000000000${keys++ % 10}`);
    return null;
  }

  async function signedIn(): Promise<Mock> {
    const mock = setupMock();
    await mock.store.load();
    const session = await mock.api.guardLogin({
      identifier: "g01",
      password: "Gardien01",
      deviceId: mock.store.getDeviceId(),
    });
    await mock.store.setToken(session.token);
    await render(
      <SessionProvider store={mock.store} api={mock.api}>
        <Probe />
      </SessionProvider>,
    );
    // The provider renders its children once the startup session check is done.
    for (let i = 0; i < 200 && (blocs as unknown) === undefined; i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
    return mock;
  }

  it("fetches the 11 Blocs with the current representative numbers", async () => {
    await signedIn();
    await act(() => blocs.reload());
    expect(blocs.blocs?.map((b) => b.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(blocs.blocs?.find((b) => b.number === 5)?.representativePhone).toBeTruthy();
  });

  /** The Responsable changes a Bloc's representative on the mock (PATCH /blocs/{number}). */
  async function supervisorSets(mock: Mock, body: Record<string, unknown>) {
    const login = await mock.app.inject({
      method: "POST",
      url: "/v1/auth/supervisor/login",
      payload: { password: "Responsable01", deviceId: "6f1c2a4e-1b2c-4d3e-8f90-123456789abd" },
    });
    const { token } = login.json<{ token: string }>();
    const res = await mock.app.inject({
      method: "PATCH",
      url: "/v1/blocs/5",
      headers: { authorization: `Bearer ${token}` },
      payload: body,
    });
    expect(res.statusCode).toBe(200);
  }

  const callScreenFor = (bloc: Bloc | undefined, openUrl: jest.Mock) => (
    <CallScreen
      blocNumber={5}
      bloc={bloc ?? null}
      loading={false}
      loadMessage={null}
      reason=""
      onReasonChange={jest.fn()}
      onCallStarted={jest.fn()}
      callStatus="idle"
      callMessage={null}
      onRetry={jest.fn()}
      openUrl={openUrl}
    />
  );

  it("dials the new number right after the Responsable changes it (004:T019, SC-002)", async () => {
    const mock = await signedIn();
    await act(() => blocs.reload());
    expect(blocs.blocs?.find((b) => b.number === 5)?.representativePhone).toBe("0550000005");

    await supervisorSets(mock, { representativePhone: "06 61 23 45 67" });

    // The call screen fetches the Blocs each time it opens: no restart, no stale number.
    await act(() => blocs.reload());
    const bloc = blocs.blocs?.find((b) => b.number === 5);
    expect(bloc?.representativePhone).toBe("0661234567");
    const openUrl = jest.fn(() => Promise.resolve());
    await withI18n(callScreenFor(bloc, openUrl));
    expect(screen.getByTestId("call-phone")).toHaveTextContent("Numéro : 0661234567");
    await fireEvent.press(screen.getByTestId("call-button"));
    expect(openUrl).toHaveBeenCalledWith("tel:0661234567");
    expect(openUrl).not.toHaveBeenCalledWith("tel:0550000005");
  });

  it("says no number is available once the Responsable clears it (004:T019)", async () => {
    const mock = await signedIn();
    await supervisorSets(mock, { representativeName: null, representativePhone: null });
    await act(() => blocs.reload());
    const bloc = blocs.blocs?.find((b) => b.number === 5);
    expect(bloc?.representativePhone).toBeNull();
    const openUrl = jest.fn(() => Promise.resolve());
    await withI18n(callScreenFor(bloc, openUrl));
    expect(screen.getByTestId("call-button-unavailable")).toBeOnTheScreen();
    expect(screen.queryByTestId("call-button")).toBeNull();
  });

  it("records the call with its vehicle and reason", async () => {
    const mock = await signedIn();
    const vehicleId = [...mock.visits.vehicles.values()][0]!.id;
    await act(() => call.record({ bloc: 5, vehicleId, reason: "  Livraison " }));
    expect(call.status).toBe("saved");
    expect(mock.visits.calls).toHaveLength(1);
    expect(mock.visits.calls[0]).toMatchObject({ bloc: 5 });
  });

  it("retries a failed save with the same key: the call is recorded once", async () => {
    const mock = await signedIn();
    mock.setNetworkDown(true);
    await act(() => call.record({ bloc: 5 }));
    expect(call.status).toBe("error");
    expect(call.message).toBe("Serveur injoignable. Vérifiez la connexion.");
    mock.setNetworkDown(false);
    await act(() => call.retry());
    await act(() => call.retry()); // a double tap must not record it twice
    expect(call.status).toBe("saved");
    expect(mock.visits.calls).toHaveLength(1);
  });
});
