import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Button, ErrorBanner, useTheme } from "@visiteurs/mobile-core";
import { apiErrorText } from "../api/errorText";
import { useExportsSource } from "../fake/ExportsSourceContext";
import type { ExportFormat, ExportJob, ExportSearch } from "../fake/exports";
import { formatDateTime } from "../format";
import { useT, type AppMessageKey } from "../i18n";
import { defaultDeps, downloadAndShare, type DownloadDeps } from "./download";

export interface ExportsScreenProps {
  /** The search whose results are exported (003's filters, without cursor and limit). */
  search?: ExportSearch;
  /** Short text saying which filters apply, shown above the format choice (FR-008). */
  searchSummary?: string;
  /** Delay between two refreshes while a job is queued or running. */
  pollMs?: number;
  /** Reloads when the screen becomes visible again. */
  focused?: boolean;
  /** Replaced in tests: the phone's file and share APIs. */
  downloadDeps?: DownloadDeps;
}

const STATUS_KEYS = {
  queued: "exports.status.queued",
  running: "exports.status.running",
  done: "exports.status.done",
  failed: "exports.status.failed",
  cancelled: "exports.status.cancelled",
} as const satisfies Record<string, AppMessageKey>;

/** The status is an open enum: an unknown one gets a generic label (research 002 D-8). */
const statusKey = (status: string): AppMessageKey =>
  Object.hasOwn(STATUS_KEYS, status)
    ? STATUS_KEYS[status as keyof typeof STATUS_KEYS]
    : "exports.status.other";

const isActive = (job: ExportJob) => job.status === "queued" || job.status === "running";

/** Export of a search's results as CSV (Excel) or PDF, with progress, cancel and download (006). */
export function ExportsScreen({
  search = {},
  searchSummary,
  pollMs = 1000,
  focused = true,
  downloadDeps = defaultDeps,
}: ExportsScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useExportsSource();
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(
    () =>
      source.list().then(
        (list) => setJobs(list),
        (e: unknown) => setError(apiErrorText(e)),
      ),
    [source],
  );

  const hasActive = jobs.some(isActive);
  useEffect(() => {
    if (!focused) return undefined;
    void refresh();
    if (!hasActive) return undefined;
    const timer = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(timer);
  }, [focused, hasActive, pollMs, refresh]);

  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    return action()
      .then(refresh)
      .catch((e: unknown) => setError(apiErrorText(e)))
      .finally(() => setBusy(false));
  };

  const download = (job: ExportJob) => {
    if (!job.download) return;
    const file = job.download;
    void run(async () => {
      const outcome = await downloadAndShare(file, t("exports.shareTitle"), downloadDeps);
      if (outcome === "unavailable") setNotice(t("exports.shareUnavailable"));
    });
  };

  const formatLabel = (f: ExportFormat) => (f === "csv" ? t("exports.csv") : t("exports.pdf"));

  return (
    <ScrollView
      testID="exports-screen"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("exports.title")}
      </Text>
      {searchSummary ? (
        <Text
          testID="exports-summary"
          style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
        >
          {searchSummary}
        </Text>
      ) : null}
      <ErrorBanner message={error} testID="exports-error" />
      {notice ? (
        <Text
          testID="exports-notice"
          accessibilityLiveRegion="polite"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
        >
          {notice}
        </Text>
      ) : null}

      <View style={{ gap: theme.spacing.sm }}>
        <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
          {t("exports.format")}
        </Text>
        {(["csv", "pdf"] as const).map((f) => (
          <Button
            key={f}
            label={formatLabel(f)}
            variant={format === f ? "primary" : "secondary"}
            onPress={() => setFormat(f)}
            testID={`export-format-${f}`}
          />
        ))}
        {format === "csv" ? (
          <Text
            testID="exports-excel-help"
            style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}
          >
            {t("exports.excelHelp")}
          </Text>
        ) : null}
      </View>
      <Button
        label={t("exports.create")}
        disabled={busy}
        onPress={() => void run(() => source.create(format, search))}
        testID="export-create"
      />

      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "700" }}
      >
        {t("exports.recent")}
      </Text>
      {jobs.length === 0 ? (
        <Text
          testID="exports-empty"
          style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
        >
          {t("exports.empty")}
        </Text>
      ) : null}
      {jobs.map((job) => (
        <View
          key={job.id}
          testID={`export-${job.id}`}
          style={{
            borderWidth: 2,
            borderColor: theme.colors.border,
            borderRadius: theme.radii.md,
            padding: theme.spacing.md,
            gap: theme.spacing.sm,
          }}
        >
          <Text
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "700" }}
          >
            {`${formatLabel(job.format)} · ${formatDateTime(job.createdAt)}`}
          </Text>
          <Text
            testID={`export-status-${job.id}`}
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}
          >
            {t(statusKey(job.status))}
            {job.status === "running" && job.totalRows
              ? ` · ${t("exports.progress", { done: job.doneRows, total: job.totalRows })}`
              : ""}
            {job.status === "done" && job.totalRows !== null
              ? ` · ${t("exports.rows", { count: job.totalRows })}`
              : ""}
          </Text>
          {job.status === "done" && job.expiresAt ? (
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
              {t("exports.expires", { time: formatDateTime(job.expiresAt) })}
            </Text>
          ) : null}
          {isActive(job) ? (
            <Button
              label={t("exports.cancel")}
              variant="secondary"
              disabled={busy}
              onPress={() => void run(() => source.remove(job.id))}
              testID={`export-cancel-${job.id}`}
            />
          ) : null}
          {job.status === "done" && job.download ? (
            <>
              <Button
                label={t("exports.download")}
                disabled={busy}
                onPress={() => download(job)}
                testID={`export-download-${job.id}`}
              />
              <Button
                label={t("exports.delete")}
                variant="danger"
                disabled={busy}
                onPress={() => void run(() => source.remove(job.id))}
                testID={`export-delete-${job.id}`}
              />
            </>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}
