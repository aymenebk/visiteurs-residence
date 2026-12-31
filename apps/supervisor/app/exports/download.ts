import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { fixtureCsv, type ExportDownload } from "../fake/exports";

/** What the download needs from the phone; replaced in tests (no native modules in Jest). */
export interface DownloadDeps {
  /** Saves the file in the app's cache and returns its local `file://` URI. */
  save: (download: ExportDownload) => Promise<string>;
  canShare: () => Promise<boolean>;
  share: (uri: string, mimeType: string, title: string) => Promise<void>;
}

const MIME = { csv: "text/csv", pdf: "application/pdf" } as const;
/** `fixture://…` links come from the fake source: a small CSV is written instead of downloading. */
const FIXTURE_SCHEME = "fixture://";
const EXPORT_FILE = /^passages_.*\.(csv|pdf)$/;

/**
 * Deletes the exported files kept by earlier shares: they contain plates. Called before a new
 * download and on the sign-in screen, not right after sharing: the chosen app may still be reading.
 */
export function deleteExportedFiles(cache: Directory = new Directory(Paths.cache)): void {
  try {
    for (const file of cache.list()) {
      if (file instanceof File && EXPORT_FILE.test(file.name)) file.delete();
    }
  } catch {
    /* tried again at the next sign-in or export */
  }
}

export const defaultDeps: DownloadDeps = {
  save: async (download) => {
    deleteExportedFiles();
    const file = new File(new Directory(Paths.cache), download.fileName);
    if (download.url.startsWith(FIXTURE_SCHEME)) {
      file.create({ overwrite: true });
      await file.write(fixtureCsv(new Date()));
      return file.uri;
    }
    const saved = await File.downloadFileAsync(download.url, file, { idempotent: true });
    return saved.uri;
  },
  canShare: () => Sharing.isAvailableAsync(),
  share: (uri, mimeType, title) => Sharing.shareAsync(uri, { mimeType, dialogTitle: title }),
};

/** MIME type of an export file, from its extension. */
export function mimeTypeOf(fileName: string): string {
  return fileName.toLowerCase().endsWith(".pdf") ? MIME.pdf : MIME.csv;
}

export type DownloadOutcome = "shared" | "unavailable";

/**
 * Downloads the finished export and opens the share sheet, so the Responsable can send it to
 * Excel, e-mail or Drive (006 US1). « unavailable » when the phone has no share sheet.
 */
export async function downloadAndShare(
  download: ExportDownload,
  title: string,
  deps: DownloadDeps = defaultDeps,
): Promise<DownloadOutcome> {
  const uri = await deps.save(download);
  if (!(await deps.canShare())) return "unavailable";
  await deps.share(uri, mimeTypeOf(download.fileName), title);
  return "shared";
}
