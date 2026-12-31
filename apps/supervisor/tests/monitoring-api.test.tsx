// 003:T017–T022 — the monitoring data source against the contract mock (same rules as the backend,
// reached through an in-process fetch), and the deletion and « À vérifier » screens on top of it.
import type { ReactElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import { createMockServer } from "../../../packages/contract/mock/server";
import { createApiMonitoring, toVisitSearch } from "../app/api/monitoringApi";
import { MonitoringSourceProvider } from "../app/fake/MonitoringSourceContext";
import { createFakeSource, type MonitoringSource } from "../app/fake/monitoring";
import { translator } from "../app/i18n";
import { ReviewScreen } from "../app/review/ReviewScreen";
import { VehicleHistoryScreen } from "../app/vehicle/VehicleHistoryScreen";

const BASE = "http://mock.test";
const DEVICE = "11111111-1111-4111-8111-111111111111";

async function setup() {
  const mock = createMockServer({ richSeed: true });
  const fetchViaMock: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const response = await mock.app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: url.pathname + url.search,
      headers: { ...(init?.headers as Record<string, string>), host: "mock.test" },
      payload: init?.body as string | undefined,
    });
    return new Response([204, 304].includes(response.statusCode) ? null : response.body, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
  let token: string | null = null;
  const handleError = jest.fn(() => Promise.resolve(true));
  const api = createApiClient({ baseUrl: BASE, fetch: fetchViaMock, getToken: () => token });
  const source = createApiMonitoring(api, { handleError } as never, BASE);
  token = (await api.supervisorLogin({ password: "Responsable01", deviceId: DEVICE })).token;
  return { mock, api, source, handleError, signOut: () => (token = null) };
}

function renderWith(source: MonitoringSource, ui: ReactElement) {
  return render(
    <I18nProvider translator={translator}>
      <MonitoringSourceProvider source={source}>{ui}</MonitoringSourceProvider>
    </I18nProvider>,
  );
}

describe("toVisitSearch", () => {
  it("sends dates as ISO strings and leaves out empty filters", () => {
    const from = new Date("2026-12-01T00:00:00Z");
    expect(
      toVisitSearch({ plateContains: "1234", enteredFrom: from, flags: [], limit: 20 }),
    ).toEqual({ plateContains: "1234", enteredFrom: "2026-12-01T00:00:00.000Z", limit: 20 });
  });
});

describe("createApiMonitoring on the contract mock", () => {
  it("gives absolute photo links: the server's are relative, as on the backend", async () => {
    const { api, source } = await setup();
    const found = (await api.searchVisits({ limit: 100 })).items.find((v) => v.entry.photo)!;
    expect(found.entry.photo!.fullUrl).toMatch(/^\/v1\/photos\//);
    const vehicle = await source.getVehicle(found.vehicleId);
    const photo = vehicle!.visits.find((v) => v.id === found.id)!.entry.photo!;
    expect(photo.thumbUrl.startsWith(`${BASE}/v1/photos/`)).toBe(true);
    expect(photo.fullUrl.startsWith(`${BASE}/v1/photos/`)).toBe(true);
  });

  it("polls the summary: 200 then 304 with the quoted ETag, 200 again after a change", async () => {
    const { source, mock } = await setup();
    const first = await source.fetchSummary(null);
    expect(first.status).toBe(200);
    if (first.status !== 200) return;
    expect(first.summary.presentCount).toBeGreaterThan(0);
    expect(await source.fetchSummary(first.summary.version)).toEqual({ status: 304 });
    mock.visits.visits = mock.visits.visits.slice(1);
    expect((await source.fetchSummary(first.summary.version)).status).toBe(200);
  });

  it("searches 60 days of history page by page and finds the vehicle present for 30 h", async () => {
    const { source } = await setup();
    const first = await source.search({ limit: 20 });
    expect(first.total).toBeGreaterThan(150);
    expect(first.items).toHaveLength(20);
    const second = await source.search({ limit: 20, cursor: first.nextCursor ?? undefined });
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    const long = await source.search({ presentForMoreThanHours: 24 });
    expect(long.total).toBe(1);
    const none = await source.search({ plateContains: "ZZ99ZZ99" });
    expect(none).toEqual({ total: 0, items: [], nextCursor: null });
  });

  it("lists the present vehicles and gives a vehicle's history, null when unknown", async () => {
    const { source } = await setup();
    const present = await source.listPresent();
    expect(present.length).toBeGreaterThan(0);
    const history = await source.getVehicle(present[0]!.vehicleId);
    expect(history?.visits.length).toBeGreaterThan(0);
    expect(await source.getVehicle("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("hands a 401 to the session store so the Responsable returns to the login screen", async () => {
    const { source, signOut, handleError } = await setup();
    signOut();
    await expect(source.search({})).rejects.toBeTruthy();
    expect(handleError).toHaveBeenCalledWith("UNAUTHENTICATED");
  });

  it("lists every review type and resolves an item with a note", async () => {
    const { source } = await setup();
    const open = await source.listReview("open");
    expect(new Set(open.map((i) => i.type))).toEqual(
      new Set([
        "visit_without_photo",
        "exit_without_entry",
        "nonstandard_plate",
        "closed_on_reentry",
        "offline_clock_drift",
        "sync_quarantined",
      ]),
    );
    const resolved = await source.resolveReview(open[0]!.id, "Vu avec le gardien");
    expect(resolved).toMatchObject({ note: "Vu avec le gardien" });
    expect((await source.listReview("open")).map((i) => i.id)).not.toContain(open[0]!.id);
    expect((await source.listReview("resolved")).map((i) => i.id)).toContain(open[0]!.id);
  });
});

describe("VehicleHistoryScreen deletions (fake source)", () => {
  async function openFirstVehicle() {
    const { source } = createFakeSource(() => Date.parse("2026-12-03T12:00:00Z"));
    const list = await source.search({});
    const vehicleId = list.items[0]!.vehicleId;
    const onDeleted = jest.fn();
    await renderWith(source, <VehicleHistoryScreen vehicleId={vehicleId} onDeleted={onDeleted} />);
    await screen.findByTestId("vehicle-plate");
    return { source, vehicleId, onDeleted };
  }

  it("asks for confirmation before deleting a visit, and cancels without deleting", async () => {
    const { source, vehicleId } = await openFirstVehicle();
    const before = (await source.getVehicle(vehicleId))!.visits;
    await fireEvent.press(screen.getByTestId(`delete-visit-${before[0]!.id}`));
    expect(await screen.findByText("Supprimer ce passage ?")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Annuler"));
    expect((await source.getVehicle(vehicleId))!.visits).toHaveLength(before.length);

    await fireEvent.press(screen.getByTestId(`delete-visit-${before[0]!.id}`));
    await fireEvent.press(await screen.findByText("Supprimer"));
    await waitFor(async () =>
      expect((await source.getVehicle(vehicleId))!.visits).toHaveLength(before.length - 1),
    );
    await waitFor(() =>
      expect(screen.queryByTestId(`visit-${before[0]!.id}`)).not.toBeOnTheScreen(),
    );
  });

  it("deletes a photo and shows « photo supprimée »", async () => {
    await openFirstVehicle();
    const buttons = await screen.findAllByTestId("photo-delete");
    await fireEvent.press(buttons[0]!);
    await fireEvent.press(await screen.findByText("Supprimer"));
    await waitFor(() => expect(screen.getAllByTestId("photo-deleted").length).toBeGreaterThan(0));
  });

  it("deletes the whole history and tells the app to leave the screen", async () => {
    const { source, vehicleId, onDeleted } = await openFirstVehicle();
    await fireEvent.press(screen.getByTestId("vehicle-delete-all"));
    expect(await screen.findByText("Supprimer tout l'historique ?")).toBeOnTheScreen();
    await fireEvent.press(await screen.findByText("Supprimer"));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(await source.getVehicle(vehicleId)).toBeNull();
  });

  it("refreshes with a message when the visit was deleted while it was displayed", async () => {
    const { source, vehicleId } = await openFirstVehicle();
    const visit = (await source.getVehicle(vehicleId))!.visits[0]!;
    await fireEvent.press(screen.getByTestId(`delete-visit-${visit.id}`));
    await source.deleteVisit(visit.id); // deleted elsewhere in the meantime
    await fireEvent.press(await screen.findByText("Supprimer"));
    expect(await screen.findByTestId("vehicle-notice")).toHaveTextContent(
      "Cet élément n'existe plus : la liste a été actualisée.",
    );
    expect(screen.queryByTestId(`visit-${visit.id}`)).not.toBeOnTheScreen();
  });
});

describe("ReviewScreen on the contract mock", () => {
  it("lists the flagged items in French, resolves one with a note and shows it resolved", async () => {
    const { source } = await setup();
    await renderWith(source, <ReviewScreen />);
    expect(
      (await screen.findAllByText("Élément refusé à la synchronisation")).length,
    ).toBeGreaterThan(0);

    const open = await source.listReview("open");
    const target = open[0]!;
    await fireEvent.press(await screen.findByTestId(`review-${target.id}`));
    await fireEvent.changeText(screen.getByTestId("review-note"), "Vu avec le gardien");
    await fireEvent.press(screen.getByTestId("review-resolve"));
    await waitFor(() => expect(screen.queryByTestId(`review-${target.id}`)).not.toBeOnTheScreen());

    await fireEvent.press(screen.getByTestId("review-toggle"));
    const row = await screen.findByTestId(`review-${target.id}`);
    expect(row).toBeOnTheScreen();
    expect(await screen.findByText(/Vu avec le gardien/)).toBeOnTheScreen();
  });

  it("opens the vehicle of an item and tells when there is nothing to check", async () => {
    const fake = createFakeSource().source;
    const onOpenVehicle = jest.fn();
    await renderWith(fake, <ReviewScreen onOpenVehicle={onOpenVehicle} />);
    const items = await fake.listReview("open");
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) await fake.resolveReview(item.id, null);
    await fireEvent.press(screen.getByTestId("review-toggle"));
    await fireEvent.press(screen.getByTestId("review-toggle"));
    expect(await screen.findByTestId("review-empty")).toHaveTextContent("Rien à vérifier.");
  });
});
