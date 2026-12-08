import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import type { QuarantinedItemDetail } from "@visiteurs/contract";
import {
  Button,
  DataTableRow,
  ErrorBanner,
  PhotoViewer,
  TextField,
  errorMessage,
  useTheme,
} from "@visiteurs/mobile-core";
import { apiErrorText } from "../../api/errorText";
import { CLOCK_DRIFT_THRESHOLD_SECONDS } from "../../fake/quarantine";
import { useMonitoringSource } from "../../fake/MonitoringSourceContext";
import { useQuarantineSource } from "../../fake/QuarantineSourceContext";
import { formatDateTime } from "../../format";
import { translator, useT } from "../../i18n";

export interface QuarantineDetailScreenProps {
  quarantineId: string;
  /** Called after the item was resolved (the « À vérifier » list no longer shows it). */
  onResolved?: () => void;
}

const text = (value: unknown): string | null =>
  typeof value === "string" || typeof value === "number" ? String(value) : null;

/** « 12 min en avance » / « 10 min de retard » for the phone clock, from the server's offset. */
function offsetLabel(seconds: number, t: ReturnType<typeof useT>): string {
  const minutes = Math.round(Math.abs(seconds) / 60);
  if (Math.abs(seconds) < 60) return t("quarantine.offsetNone");
  // Server clock minus phone clock: positive means the phone was behind.
  return seconds > 0
    ? t("quarantine.offsetBehind", { minutes })
    : t("quarantine.offsetAhead", { minutes });
}

/** An offline item the server kept at sync (005 US4): what was sent, why it was refused, by whom. */
export function QuarantineDetailScreen({ quarantineId, onResolved }: QuarantineDetailScreenProps) {
  const theme = useTheme();
  const t = useT();
  const quarantine = useQuarantineSource();
  const monitoring = useMonitoringSource();
  const [item, setItem] = useState<QuarantinedItemDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [viewing, setViewing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    quarantine.getItem(quarantineId).then(
      (found) => {
        if (!cancelled) setItem(found);
      },
      (e: unknown) => {
        if (cancelled) return;
        setItem(null);
        setError(apiErrorText(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [quarantine, quarantineId]);

  const resolve = (found: QuarantinedItemDetail) => {
    setBusy(true);
    setError(null);
    monitoring
      .resolveReview(found.reviewItemId, note.trim() === "" ? null : note.trim())
      .then(() => {
        setDone(true);
        onResolved?.();
      })
      .catch((e: unknown) => setError(apiErrorText(e)))
      .finally(() => setBusy(false));
  };

  const plate = text(item?.payload["plate"]);
  const bloc = text(item?.payload["bloc"]);
  const apartment = text(item?.payload["apartment"]);
  const drift = item?.clockOffsetSeconds;
  const drifting = drift !== undefined && Math.abs(drift) > CLOCK_DRIFT_THRESHOLD_SECONDS;

  return (
    <ScrollView
      testID="quarantine-detail"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("quarantine.title")}
      </Text>
      <ErrorBanner message={error} testID="quarantine-error" />
      {item ? (
        <>
          <ErrorBanner
            message={errorMessage(item.reason, {}, translator)}
            testID="quarantine-reason"
          />
          <DataTableRow
            testID="quarantine-data"
            title={plate ?? t("quarantine.noPlate")}
            details={[
              {
                label: t("quarantine.kind"),
                value: item.kind === "entry" ? t("visit.entry") : t("visit.exit"),
              },
              ...(bloc ? [{ label: t("visit.bloc"), value: bloc.padStart(2, "0") }] : []),
              ...(apartment
                ? [{ label: t("visit.apartment"), value: apartment.padStart(2, "0") }]
                : []),
              { label: t("quarantine.capturedAt"), value: formatDateTime(item.capturedAt) },
              { label: t("quarantine.receivedAt"), value: formatDateTime(item.receivedAt) },
            ]}
          />
          <DataTableRow
            testID="quarantine-people"
            title={t("quarantine.people")}
            details={[
              {
                label: t("quarantine.madeBy"),
                value: item.madeBy ? item.madeBy.identifier : t("quarantine.unknownAuthor"),
              },
              { label: t("quarantine.submittedBy"), value: item.submittedBy.identifier },
            ]}
          />
          {drift !== undefined ? (
            <Text
              testID="quarantine-offset"
              style={{
                color: drifting ? theme.colors.text : theme.colors.textMuted,
                fontSize: theme.fontSizes.body,
                fontWeight: drifting ? "700" : "400",
              }}
            >
              {`${t("quarantine.offset")} : ${offsetLabel(drift, t)}${drifting ? ` — ${t("quarantine.offsetWarning")}` : ""}`}
            </Text>
          ) : null}
          {item.photo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("vehicle.photoOpen")}
              onPress={() => setViewing(true)}
              testID="quarantine-photo"
              style={{ minHeight: theme.minTouchTarget }}
            >
              <Image
                source={{ uri: item.photo.thumbUrl }}
                style={{
                  width: 160,
                  height: 120,
                  borderRadius: theme.radii.md,
                  backgroundColor: theme.colors.surface,
                }}
              />
            </Pressable>
          ) : (
            <Text
              testID="quarantine-no-photo"
              style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
            >
              {t("photo.none")}
            </Text>
          )}
          {done ? (
            <Text
              testID="quarantine-resolved"
              accessibilityLiveRegion="polite"
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSizes.body,
                fontWeight: "600",
              }}
            >
              {t("quarantine.resolved")}
            </Text>
          ) : (
            <View style={{ gap: theme.spacing.md }}>
              <TextField
                label={t("review.note")}
                value={note}
                onChangeText={setNote}
                maxLength={500}
                testID="quarantine-note"
              />
              <Button
                label={t("review.resolve")}
                disabled={busy}
                onPress={() => resolve(item)}
                testID="quarantine-resolve"
              />
            </View>
          )}
          <PhotoViewer
            visible={viewing}
            uri={item.photo?.fullUrl ?? null}
            onClose={() => setViewing(false)}
          />
        </>
      ) : null}
    </ScrollView>
  );
}
