// What an export line holds and how it reads, shared by the CSV writer and the PDF template
// (research 006 D-3; packages/contract/README.md « Export file formats »). French text (FR-009),
// dates `AAAA-MM-JJ HH:MM` in the residence's time zone, never a photo (FR-005).
import type { ExportSearch } from "@visiteurs/contract";

/** One visit of the search, as exported (FR-003). */
export interface ExportRow {
  plate: string;
  bloc: number;
  apartment: number;
  enteredAt: Date;
  exitedAt: Date | null;
  entryGuard: string;
  exitGuard: string | null;
}

export const COLUMNS = [
  "Matricule",
  "Bloc",
  "Appartement",
  "Entrée",
  "Sortie",
  "Gardien entrée",
  "Gardien sortie",
  "Statut",
] as const;

const pad = (n: number) => String(n).padStart(2, "0");

const formatters = new Map<string, Intl.DateTimeFormat>();

/** `AAAA-MM-JJ HH:MM` in `timeZone` (24 h). */
export function localDateTime(date: Date, timeZone: string): string {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, format);
  }
  const part = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]));
  return `${part["year"]}-${part["month"]}-${part["day"]} ${part["hour"]}:${part["minute"]}`;
}

/** The cells of one line, in COLUMNS order. */
export function rowCells(row: ExportRow, timeZone: string): string[] {
  return [
    row.plate,
    pad(row.bloc),
    pad(row.apartment),
    localDateTime(row.enteredAt, timeZone),
    row.exitedAt ? localDateTime(row.exitedAt, timeZone) : "",
    row.entryGuard,
    row.exitGuard ?? "",
    row.exitedAt ? "sorti" : "présent",
  ];
}

const FLAG_LABELS: Record<NonNullable<ExportSearch["flags"]>[number], string> = {
  without_photo: "sans photo",
  nonstandard_plate: "plaque non standard",
  closed_on_reentry: "clôturé à la ré-entrée",
  offline: "hors ligne",
};

/**
 * The filters in plain French (FR-008), for line 2 of the CSV and the PDF header. The plate
 * fragment is written here — the file is the Responsable's — but never in the audit log.
 */
export function describeFilters(
  search: ExportSearch,
  timeZone: string,
  guardIdentifier?: string,
): string {
  const at = (iso: string) => localDateTime(new Date(iso), timeZone);
  const parts: string[] = [];
  if (search.plateContains) parts.push(`plaque contient ${search.plateContains}`);
  if (search.bloc !== undefined) parts.push(`Bloc ${pad(search.bloc)}`);
  if (search.apartment !== undefined) parts.push(`Appartement ${pad(search.apartment)}`);
  if (search.status) parts.push(search.status === "present" ? "présents" : "sortis");
  if (search.enteredFrom) parts.push(`entrés depuis le ${at(search.enteredFrom)}`);
  if (search.enteredTo) parts.push(`entrés jusqu'au ${at(search.enteredTo)}`);
  if (search.exitedFrom) parts.push(`sortis depuis le ${at(search.exitedFrom)}`);
  if (search.exitedTo) parts.push(`sortis jusqu'au ${at(search.exitedTo)}`);
  if (search.guardId) parts.push(`gardien ${guardIdentifier ?? "inconnu"}`);
  if (search.presentForMoreThanHours !== undefined) {
    parts.push(`présents depuis plus de ${search.presentForMoreThanHours} h`);
  }
  if (search.flags?.length) {
    parts.push(`signalements : ${search.flags.map((f) => FLAG_LABELS[f]).join(", ")}`);
  }
  return parts.length ? parts.join(" ; ") : "aucun filtre";
}

/** `passages_AAAA-MM-JJ_HHMM.csv` / `.pdf`, in the residence's time zone (contract ExportDownload). */
export function exportFileName(format: "csv" | "pdf", producedAt: Date, timeZone: string): string {
  const stamp = localDateTime(producedAt, timeZone).replace(" ", "_").replace(":", "");
  return `passages_${stamp}.${format}`;
}
