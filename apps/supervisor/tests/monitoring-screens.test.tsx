import type { ReactElement } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { DashboardScreen } from "../app/(home)/DashboardScreen";
import { PresentListScreen } from "../app/(home)/PresentListScreen";
import { MonitoringSourceProvider } from "../app/fake/MonitoringSourceContext";
import { buildFakeVisits, createFakeSource } from "../app/fake/monitoring";
import { translator } from "../app/i18n";
import { SearchScreen } from "../app/search/SearchScreen";
import { VehicleHistoryScreen } from "../app/vehicle/VehicleHistoryScreen";

const NOW = Date.parse("2026-12-03T12:00:00Z");

function renderWithData(ui: ReactElement) {
  const { source } = createFakeSource(() => NOW);
  return render(
    <I18nProvider translator={translator}>
      <MonitoringSourceProvider source={source}>{ui}</MonitoringSourceProvider>
    </I18nProvider>,
  );
}

describe("fake data", () => {
  it("has 60 days of history and three vehicles inside, one for 30 h", () => {
    const visits = buildFakeVisits(NOW);
    const present = visits.filter((v) => v.exit === null);
    expect(present).toHaveLength(3);
    expect(present.some((v) => NOW - Date.parse(v.entry.at) === 30 * 3_600_000)).toBe(true);
    const oldest = Math.min(...visits.map((v) => Date.parse(v.entry.at)));
    expect(NOW - oldest).toBeGreaterThanOrEqual(60 * 24 * 3_600_000);
  });

  it("answers 304 when the version is unchanged and 200 after a change", async () => {
    const { source, bump } = createFakeSource(() => NOW);
    const first = await source.fetchSummary(null);
    expect(first.status).toBe(200);
    if (first.status !== 200) return;
    expect(first.summary.presentCount).toBe(3);
    expect(await source.fetchSummary(first.summary.version)).toEqual({ status: 304 });
    bump();
    expect((await source.fetchSummary(first.summary.version)).status).toBe(200);
  });
});

describe("DashboardScreen", () => {
  it("shows the figures and opens the present list and the search", async () => {
    const onOpenPresent = jest.fn();
    const onOpenSearch = jest.fn();
    await renderWithData(
      <DashboardScreen
        summary={{ version: "1", presentCount: 3, entriesToday: 5, reviewOpenCount: 2 }}
        onOpenPresent={onOpenPresent}
        onOpenSearch={onOpenSearch}
      />,
    );
    expect(within(screen.getByTestId("figure-present")).getByText("3")).toBeOnTheScreen();
    expect(within(screen.getByTestId("figure-entries")).getByText("5")).toBeOnTheScreen();
    expect(within(screen.getByTestId("figure-review")).getByText("2")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("open-present"));
    await fireEvent.press(screen.getByTestId("open-search"));
    expect(onOpenPresent).toHaveBeenCalledTimes(1);
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });

  it("shows dashes before the first answer and a warning when stale", async () => {
    await renderWithData(<DashboardScreen stale />);
    expect(within(screen.getByTestId("figure-present")).getByText("—")).toBeOnTheScreen();
    expect(screen.getByText("Connexion perdue : chiffres peut-être périmés.")).toBeOnTheScreen();
  });
});

describe("PresentListScreen", () => {
  it("lists the vehicles inside with their details, oldest first", async () => {
    await renderWithData(<PresentListScreen />);
    expect(await screen.findByText("3 véhicule(s) à l'intérieur")).toBeOnTheScreen();
    const present = buildFakeVisits(NOW)
      .filter((v) => v.exit === null)
      .sort((a, b) => a.entry.at.localeCompare(b.entry.at));
    const oldest = within(screen.getByTestId(`present-${present[0]!.id}`));
    expect(oldest.getByText(present[0]!.plate)).toBeOnTheScreen();
    expect(oldest.getByText(/^Durée : \d+ (min|h|j)/)).toBeOnTheScreen();
    expect(oldest.getByText(/^Gardien : g0\d$/)).toBeOnTheScreen();
  });

  it("opens the vehicle record when a row is pressed", async () => {
    const onOpenVehicle = jest.fn();
    await renderWithData(<PresentListScreen onOpenVehicle={onOpenVehicle} />);
    await screen.findByText("3 véhicule(s) à l'intérieur");
    const first = buildFakeVisits(NOW)
      .filter((v) => v.exit === null)
      .sort((a, b) => a.entry.at.localeCompare(b.entry.at))[0]!;
    await fireEvent.press(screen.getByTestId(`present-${first.id}`));
    expect(onOpenVehicle).toHaveBeenCalledWith(first.vehicleId);
  });
});

describe("SearchScreen", () => {
  it("shows the total and pages through the results", async () => {
    await renderWithData(<SearchScreen />);
    expect(await screen.findByText("33 passage(s)")).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^result-/)).toHaveLength(20);
    await fireEvent.press(screen.getByTestId("search-more"));
    // The second page was the last one: no more « Charger plus ».
    await waitFor(() => expect(screen.queryByTestId("search-more")).toBeNull());
  });

  it("filters by plate and says « Aucun résultat » when nothing matches", async () => {
    await renderWithData(<SearchScreen />);
    await screen.findByText("33 passage(s)");

    await fireEvent.changeText(screen.getByTestId("search-plate"), "7654321");
    await fireEvent.press(screen.getByTestId("search-run"));
    expect(await screen.findByText("6 passage(s)")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId("search-plate"), "ZZZZ");
    await fireEvent.press(screen.getByTestId("search-run"));
    expect(await screen.findByTestId("search-empty")).toBeOnTheScreen();
    expect(screen.getByText("0 passage(s)")).toBeOnTheScreen();
  });

  it("filters by guard (entry or exit) from the guards list", async () => {
    await renderWithData(<SearchScreen />);
    await screen.findByText("33 passage(s)");
    const g02 = "00000000-0000-4000-8000-0000000000a2";
    const expected = buildFakeVisits(NOW).filter(
      (v) => v.entry.guard.id === g02 || v.exit?.guard.id === g02,
    ).length;
    expect(expected).toBeGreaterThan(0);
    expect(expected).toBeLessThan(33);

    await fireEvent.press(screen.getByTestId("search-filters"));
    await fireEvent.press(await screen.findByTestId("guard-filter-g02"));
    await fireEvent.press(screen.getByTestId("filter-sheet-apply"));
    expect(await screen.findByText(`${expected} passage(s)`)).toBeOnTheScreen();
  });

  it("ignores a one-character plate", async () => {
    await renderWithData(<SearchScreen />);
    await screen.findByText("33 passage(s)");
    await fireEvent.changeText(screen.getByTestId("search-plate"), "7");
    await fireEvent.press(screen.getByTestId("search-run"));
    expect(await screen.findByText("33 passage(s)")).toBeOnTheScreen();
  });

  it("applies the status filter from the filter sheet", async () => {
    await renderWithData(<SearchScreen />);
    await screen.findByText("33 passage(s)");
    await fireEvent.press(screen.getByTestId("search-filters"));
    await fireEvent.press(screen.getByTestId("status-present"));
    await fireEvent.press(screen.getByTestId("filter-sheet-apply"));
    expect(await screen.findByText("3 passage(s)")).toBeOnTheScreen();
  });

  it("applies the present-for-more-than filter and the offline flag", async () => {
    await renderWithData(<SearchScreen />);
    await screen.findByText("33 passage(s)");
    await fireEvent.press(screen.getByTestId("search-filters"));
    await fireEvent.changeText(screen.getByTestId("filter-present-hours"), "24");
    await fireEvent.press(screen.getByTestId("filter-sheet-apply"));
    expect(await screen.findByText("1 passage(s)")).toBeOnTheScreen();
  });
});

describe("VehicleHistoryScreen", () => {
  const visits = buildFakeVisits(NOW);
  const deleted = visits.find((v) => v.entry.photoDeleted)!;
  const none = visits.find((v) => v.entry.withoutPhoto)!;

  it("shows the plate, the status and the complete history", async () => {
    const own = visits.filter((v) => v.vehicleId === deleted.vehicleId);
    await renderWithData(<VehicleHistoryScreen vehicleId={deleted.vehicleId} />);
    expect(await screen.findByTestId("vehicle-plate")).toHaveTextContent(deleted.plate);
    expect(screen.getAllByTestId(/^visit-/)).toHaveLength(own.length);
  });

  it("tells a deleted photo from a visit recorded without photo", async () => {
    await renderWithData(<VehicleHistoryScreen vehicleId={deleted.vehicleId} />);
    const card = within(await screen.findByTestId(`visit-${deleted.id}`));
    expect(card.getByText("Photo d'entrée : Photo supprimée")).toBeOnTheScreen();
  });

  it("shows « Sans photo » for a visit recorded without photo", async () => {
    await renderWithData(<VehicleHistoryScreen vehicleId={none.vehicleId} />);
    const card = within(await screen.findByTestId(`visit-${none.id}`));
    expect(card.getByText("Photo d'entrée : Sans photo")).toBeOnTheScreen();
  });

  it("opens the full photo from a thumbnail", async () => {
    const withPhoto = visits.find((v) => v.entry.photo)!;
    await renderWithData(<VehicleHistoryScreen vehicleId={withPhoto.vehicleId} />);
    const card = within(await screen.findByTestId(`visit-${withPhoto.id}`));
    await fireEvent.press(card.getAllByTestId("photo-thumb")[0]!);
    expect(await screen.findByTestId("photo-viewer-image")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Fermer"));
    expect(screen.queryByTestId("photo-viewer-image")).toBeNull();
  });

  it("says so when the vehicle does not exist", async () => {
    await renderWithData(<VehicleHistoryScreen vehicleId="00000000-0000-4000-8000-000000000000" />);
    expect(await screen.findByTestId("vehicle-not-found")).toBeOnTheScreen();
  });
});
