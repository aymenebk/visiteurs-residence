import { useCallback, useEffect, useState } from "react";
import { FlatList, Text, View } from "react-native";
import type { ReviewItem } from "@visiteurs/contract";
import { Button, DataTableRow, ErrorBanner, TextField, useTheme } from "@visiteurs/mobile-core";
import { apiErrorText } from "../api/errorText";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import { formatDateTime } from "../format";
import { useT, type AppMessageKey } from "../i18n";

export interface ReviewScreenProps {
  onOpenVehicle?: (vehicleId: string) => void;
  /** Opens the detail of an item kept at sync (feature 005). */
  onOpenQuarantine?: (quarantineId: string, reviewItemId: string) => void;
  /** Reloads each time the screen becomes visible again (after a resolution elsewhere). */
  focused?: boolean;
}

const TYPE_KEYS = {
  visit_without_photo: "review.type.visit_without_photo",
  exit_without_entry: "review.type.exit_without_entry",
  nonstandard_plate: "review.type.nonstandard_plate",
  closed_on_reentry: "review.type.closed_on_reentry",
  offline_clock_drift: "review.type.offline_clock_drift",
  sync_quarantined: "review.type.sync_quarantined",
} as const satisfies Record<string, AppMessageKey>;

/** The type is an open enum: an unknown one gets a generic label (research 002 D-8). */
const typeKey = (type: string): AppMessageKey =>
  Object.hasOwn(TYPE_KEYS, type) ? TYPE_KEYS[type as keyof typeof TYPE_KEYS] : "review.type.other";

/** « À vérifier » (CDC §4.3): flagged items, open or resolved, resolved with an optional note. */
export function ReviewScreen({
  onOpenVehicle,
  onOpenQuarantine,
  focused = true,
}: ReviewScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useMonitoringSource();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (which: "open" | "resolved") =>
      source.listReview(which).then(
        (list) => {
          setItems(list);
          setError(null);
        },
        (e: unknown) => setError(apiErrorText(e)),
      ),
    [source],
  );

  useEffect(() => {
    if (!focused) return;
    void load(status);
  }, [focused, status, load]);

  const resolve = (item: ReviewItem) => {
    setBusy(true);
    setError(null);
    source
      .resolveReview(item.id, note.trim() === "" ? null : note.trim())
      .then(() => {
        setSelected(null);
        setNote("");
        return load(status);
      })
      .catch((e: unknown) => setError(apiErrorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <View testID="review-screen" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("review.title")}
        </Text>
        <ErrorBanner message={error} testID="review-error" />
        <Button
          label={status === "open" ? t("review.showResolved") : t("review.showOpen")}
          variant="secondary"
          onPress={() => {
            setSelected(null);
            setItems(null);
            setStatus(status === "open" ? "resolved" : "open");
          }}
          testID="review-toggle"
        />
      </View>
      <FlatList
        data={items ?? []}
        keyExtractor={(i) => i.id}
        ListEmptyComponent={
          items ? (
            <Text
              testID="review-empty"
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSizes.body,
                padding: theme.spacing.lg,
              }}
            >
              {status === "open" ? t("review.empty") : t("review.emptyResolved")}
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const open = selected === item.id;
          return (
            <View>
              <DataTableRow
                testID={`review-${item.id}`}
                title={t(typeKey(item.type))}
                details={[
                  { label: t("review.createdLabel"), value: formatDateTime(item.createdAt) },
                  ...(item.resolvedAt
                    ? [{ label: t("review.resolvedLabel"), value: formatDateTime(item.resolvedAt) }]
                    : []),
                  ...(item.note ? [{ label: t("review.noteLabel"), value: item.note }] : []),
                ]}
                onPress={() => setSelected(open ? null : item.id)}
              />
              {open ? (
                <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
                  {item.ref.vehicleId ? (
                    <Button
                      label={t("review.openVehicle")}
                      variant="secondary"
                      onPress={() => onOpenVehicle?.(item.ref.vehicleId!)}
                      testID="review-open-vehicle"
                    />
                  ) : null}
                  {item.ref.quarantineId ? (
                    <Button
                      label={t("review.openQuarantine")}
                      variant="secondary"
                      onPress={() => onOpenQuarantine?.(item.ref.quarantineId!, item.id)}
                      testID="review-open-quarantine"
                    />
                  ) : null}
                  {item.resolvedAt === null ? (
                    <>
                      <TextField
                        label={t("review.note")}
                        value={note}
                        onChangeText={setNote}
                        maxLength={500}
                        testID="review-note"
                      />
                      <Button
                        label={t("review.resolve")}
                        disabled={busy}
                        onPress={() => resolve(item)}
                        testID="review-resolve"
                      />
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}
