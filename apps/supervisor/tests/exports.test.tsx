// 006:T005–T006 — export screen on fake jobs, and the download + share step on a fixture file.
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { File, type Directory } from "expo-file-system";
import {
  deleteExportedFiles,
  downloadAndShare,
  mimeTypeOf,
  type DownloadDeps,
} from "../app/exports/download";
import { ExportsScreen } from "../app/exports/ExportsScreen";
import { ExportsSourceProvider } from "../app/fake/ExportsSourceContext";
import {
  createFakeExports,
  exportFileName,
  fixtureCsv,
  MAX_ACTIVE_EXPORTS,
} from "../app/fake/exports";
import { translator } from "../app/i18n";

const T0 = Date.parse("2026-12-03T14:30:00Z");

function clock() {
  let now = T0;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

function fakeDeps(overrides: Partial<DownloadDeps> = {}): DownloadDeps {
  return {
    save: jest.fn(() => Promise.resolve("file:///cache/passages.csv")),
    canShare: jest.fn(() => Promise.resolve(true)),
    share: jest.fn(() => Promise.resolve()),
    ...overrides,
  };
}

describe("fake export jobs", () => {
  it("go from queued to running with progress, then done with a file named like the draft", async () => {
    const c = clock();
    const source = createFakeExports(c.now, { rows: 1000 });
    const job = await source.create("csv", {});
    expect(job.status).toBe("queued");
    c.advance(1750);
    const [running] = await source.list();
    expect(running).toMatchObject({ status: "running", totalRows: 1000 });
    expect(running!.doneRows).toBeGreaterThan(0);
    expect(running!.doneRows).toBeLessThan(1000);
    c.advance(2000);
    const [done] = await source.list();
    expect(done).toMatchObject({ status: "done", doneRows: 1000 });
    expect(done!.download?.fileName).toMatch(/^passages_\d{4}-\d{2}-\d{2}_\d{4}\.csv$/);
  });

  it("refuse a 4th active job with EXPORT_QUEUE_FULL, cancel and delete, purge after one hour", async () => {
    const c = clock();
    const source = createFakeExports(c.now);
    for (let i = 0; i < MAX_ACTIVE_EXPORTS; i += 1) await source.create("pdf", {});
    await expect(source.create("csv", {})).rejects.toMatchObject({
      status: 409,
      problem: { code: "EXPORT_QUEUE_FULL" },
    });
    const [first] = await source.list();
    await source.remove(first!.id);
    expect((await source.list()).find((j) => j.id === first!.id)?.status).toBe("cancelled");
    await source.remove(first!.id); // deleting a cancelled job removes it, and is idempotent
    await source.remove(first!.id);
    expect((await source.list()).find((j) => j.id === first!.id)).toBeUndefined();
    c.advance(3_600_000 + 4000);
    expect(await source.list()).toHaveLength(0);
  });
});

describe("fixture CSV", () => {
  it("starts with the BOM, uses ; and CRLF, and keeps accents and Arabic", () => {
    const csv = fixtureCsv(new Date(T0));
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("\r\n");
    expect(csv).toContain("Plaque;Bloc;Appartement;Entrée;Sortie");
    expect(csv).toContain("à");
    expect(csv).toMatch(/[؀-ۿ]/);
    expect(exportFileName("pdf", new Date(2026, 11, 1, 14, 30))).toBe(
      "passages_2026-12-01_1430.pdf",
    );
  });
});

describe("downloadAndShare", () => {
  const download = {
    url: "fixture://passages_2026-12-03_1430.csv",
    fileName: "passages_2026-12-03_1430.csv",
    expiresAt: "2026-12-03T15:30:00Z",
    bytes: 300,
  };

  it("saves the file, then opens the share sheet with the right MIME type", async () => {
    const deps = fakeDeps();
    expect(await downloadAndShare(download, "Partager", deps)).toBe("shared");
    expect(deps.save).toHaveBeenCalledWith(download);
    expect(deps.share).toHaveBeenCalledWith("file:///cache/passages.csv", "text/csv", "Partager");
    expect(mimeTypeOf("a.PDF")).toBe("application/pdf");
  });

  it("deletes only the exported files left in the cache, and survives a failure", () => {
    const deleted: string[] = [];
    const entry = (name: string) =>
      Object.create(File.prototype, {
        name: { value: name },
        delete: { value: () => deleted.push(name) },
      }) as File;
    const files = ["passages_2026-12-31_0135.csv", "passages_x.pdf", "other.csv"].map(entry);
    deleteExportedFiles({ list: () => files } as unknown as Directory);
    expect(deleted).toEqual(["passages_2026-12-31_0135.csv", "passages_x.pdf"]);
    const broken = () => {
      throw new Error("no cache");
    };
    expect(() => deleteExportedFiles({ list: broken } as unknown as Directory)).not.toThrow();
  });

  it("says so when the phone cannot share, and lets a failed download through", async () => {
    const noShare = fakeDeps({ canShare: () => Promise.resolve(false) });
    expect(await downloadAndShare(download, "Partager", noShare)).toBe("unavailable");
    expect(noShare.share).not.toHaveBeenCalled();
    const broken = fakeDeps({ save: () => Promise.reject(new Error("disk full")) });
    await expect(downloadAndShare(download, "Partager", broken)).rejects.toThrow("disk full");
  });
});

describe("ExportsScreen", () => {
  async function renderScreen(deps = fakeDeps()) {
    const c = clock();
    const source = createFakeExports(c.now, { rows: 100 });
    await render(
      <I18nProvider translator={translator}>
        <ExportsSourceProvider source={source}>
          <ExportsScreen downloadDeps={deps} pollMs={20} searchSummary="Bloc 05" />
        </ExportsSourceProvider>
      </I18nProvider>,
    );
    return { c, source, deps };
  }

  it("explains the Excel settings for CSV only, and shows the filters used", async () => {
    await renderScreen();
    expect(screen.getByTestId("exports-summary")).toHaveTextContent("Bloc 05");
    expect(screen.getByTestId("exports-excel-help")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("export-format-pdf"));
    expect(screen.queryByTestId("exports-excel-help")).not.toBeOnTheScreen();
    expect(await screen.findByTestId("exports-empty")).toBeOnTheScreen();
  });

  it("creates a job, shows its progress, then downloads and shares it", async () => {
    const { c, deps } = await renderScreen();
    await fireEvent.press(screen.getByTestId("export-create"));
    const status = await screen.findByTestId(/^export-status-/);
    expect(status).toHaveTextContent("En attente");
    c.advance(1800);
    await waitFor(() =>
      expect(screen.getByTestId(/^export-status-/)).toHaveTextContent(
        /En cours · \d+ \/ 100 lignes/,
      ),
    );
    c.advance(2000);
    const download = await screen.findByTestId(/^export-download-/);
    expect(screen.getByTestId(/^export-status-/)).toHaveTextContent("Prêt · 100 ligne(s)");
    await fireEvent.press(download);
    await waitFor(() => expect(deps.share).toHaveBeenCalled());
  });

  it("cancels a running job and shows « Annulé »", async () => {
    const { c } = await renderScreen();
    await fireEvent.press(screen.getByTestId("export-create"));
    c.advance(1000);
    await fireEvent.press(await screen.findByTestId(/^export-cancel-/));
    await waitFor(() => expect(screen.getByTestId(/^export-status-/)).toHaveTextContent("Annulé"));
  });

  it("shows a French message when 3 exports are already running", async () => {
    await renderScreen();
    for (let i = 0; i < 4; i += 1) await fireEvent.press(screen.getByTestId("export-create"));
    expect(await screen.findByText(/Trop d'exports en cours/)).toBeOnTheScreen();
  });

  it("tells the Responsable when the share sheet is not available", async () => {
    const { c } = await renderScreen(fakeDeps({ canShare: () => Promise.resolve(false) }));
    await fireEvent.press(screen.getByTestId("export-create"));
    c.advance(4000);
    await fireEvent.press(await screen.findByTestId(/^export-download-/));
    expect(await screen.findByTestId("exports-notice")).toHaveTextContent(
      "Le partage n'est pas disponible sur ce téléphone.",
    );
  });
});
