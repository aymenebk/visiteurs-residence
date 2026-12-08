import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  FlagBadge,
  PhotoViewer,
  useTheme,
} from "@visiteurs/mobile-core";
import { apiErrorCode, apiErrorText } from "../api/errorText";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import { photoIdOf, type MonitoredMovement, type VehicleHistory } from "../fake/monitoring";
import { formatDateTime, formatSpan } from "../format";
import { useT } from "../i18n";

export interface VehicleHistoryScreenProps {
  vehicleId: string;
  /** Called after the whole history was deleted (the screen has nothing left to show). */
  onDeleted?: () => void;
}

/** What the Responsable asked to delete, waiting for the confirmation (FR-009). */
type Pending =
  { kind: "photo"; photoId: string } | { kind: "visit"; visitId: string } | { kind: "vehicle" };

interface Viewing {
  uri: string | null;
  missing: "deleted" | "none";
}

/** One movement's photo: thumbnail that opens the full photo, or why there is none. */
function MovementPhoto({
  movement,
  label,
  onOpen,
  onDelete,
}: {
  movement: MonitoredMovement;
  label: string;
  onOpen: (v: Viewing) => void;
  onDelete: (photoId: string) => void;
}) {
  const theme = useTheme();
  const t = useT();
  if (movement.photo) {
    const { thumbUrl, fullUrl } = movement.photo;
    const photoId = photoIdOf(thumbUrl);
    return (
      <View style={{ gap: theme.spacing.xs }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} : ${t("vehicle.photoOpen")}`}
          onPress={() => onOpen({ uri: fullUrl, missing: "none" })}
          testID="photo-thumb"
          style={{ minHeight: theme.minTouchTarget, gap: theme.spacing.xs }}
        >
          <Image
            source={{ uri: thumbUrl }}
            style={{
              width: 96,
              height: 72,
              borderRadius: theme.radii.md,
              backgroundColor: theme.colors.surface,
            }}
          />
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
            {label}
          </Text>
        </Pressable>
        {photoId ? (
          <Button
            label={t("vehicle.deletePhoto")}
            variant="danger"
            onPress={() => onDelete(photoId)}
            testID="photo-delete"
          />
        ) : null}
      </View>
    );
  }
  // « Photo supprimée » (deleted by the Responsable) is different from « Sans photo » (never taken).
  const text = movement.photoDeleted ? t("photo.deleted") : t("photo.none");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${text}`}
      onPress={() => onOpen({ uri: null, missing: movement.photoDeleted ? "deleted" : "none" })}
      testID={movement.photoDeleted ? "photo-deleted" : "photo-none"}
      style={{ minHeight: theme.minTouchTarget, justifyContent: "center" }}
    >
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
        {`${label} : ${text}`}
      </Text>
    </Pressable>
  );
}

/** Vehicle record (CDC §4.3): complete history with photos, most recent first. */
export function VehicleHistoryScreen({ vehicleId, onDeleted }: VehicleHistoryScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useMonitoringSource();
  const [vehicle, setVehicle] = useState<VehicleHistory | null | undefined>(undefined);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    () =>
      source.getVehicle(vehicleId).then(
        (v) => setVehicle(v),
        (e: unknown) => setError(apiErrorText(e)),
      ),
    [source, vehicleId],
  );

  useEffect(() => {
    let cancelled = false;
    void source.getVehicle(vehicleId).then(
      (v) => {
        if (!cancelled) setVehicle(v);
      },
      (e: unknown) => {
        if (!cancelled) setError(apiErrorText(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [source, vehicleId]);

  /** Runs the confirmed deletion. An item that is already gone (deleted elsewhere) just refreshes. */
  const confirmDelete = () => {
    const action = pending;
    setPending(null);
    if (!action) return;
    setError(null);
    setNotice(null);
    const call =
      action.kind === "photo"
        ? source.deletePhoto(action.photoId)
        : action.kind === "visit"
          ? source.deleteVisit(action.visitId)
          : source.deleteVehicleHistory(vehicleId);
    call
      .then(() => {
        if (action.kind === "vehicle") {
          setVehicle(null);
          setNotice(t("vehicle.deletedAll"));
          onDeleted?.();
          return undefined;
        }
        return load();
      })
      .catch((e: unknown) => {
        const code = apiErrorCode(e);
        if (
          code === "VISIT_NOT_FOUND" ||
          code === "PHOTO_NOT_FOUND" ||
          code === "VEHICLE_NOT_FOUND"
        ) {
          setNotice(t("vehicle.alreadyGone"));
          return load();
        }
        setError(apiErrorText(e));
        return undefined;
      });
  };

  const dialog = {
    photo: ["vehicle.confirmPhotoTitle", "vehicle.confirmPhoto"],
    visit: ["vehicle.confirmVisitTitle", "vehicle.confirmVisit"],
    vehicle: ["vehicle.confirmAllTitle", "vehicle.confirmAll"],
  } as const;

  return (
    <ScrollView
      testID="vehicle-history"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {t("vehicle.title")}
      </Text>
      <ErrorBanner message={error} testID="vehicle-error" />
      {notice ? (
        <Text
          testID="vehicle-notice"
          accessibilityLiveRegion="polite"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.body, fontWeight: "600" }}
        >
          {notice}
        </Text>
      ) : null}
      {vehicle === null && !notice ? (
        <Text
          testID="vehicle-not-found"
          style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
        >
          {t("vehicle.notFound")}
        </Text>
      ) : null}
      {vehicle ? (
        <>
          <View style={{ gap: theme.spacing.sm }}>
            <Text
              testID="vehicle-plate"
              style={{ color: theme.colors.text, fontSize: 28, fontWeight: "700" }}
            >
              {vehicle.plate}
            </Text>
            <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>
              {vehicle.status === "present"
                ? t("vehicle.statusPresent")
                : t("vehicle.statusExited")}
              {` · ${t("vehicle.history", { count: vehicle.visits.length })}`}
            </Text>
            {vehicle.plateNonStandard ? <FlagBadge kind="nonStandardPlate" /> : null}
            <Button
              label={t("vehicle.deleteAll")}
              variant="danger"
              onPress={() => setPending({ kind: "vehicle" })}
              testID="vehicle-delete-all"
            />
          </View>
          {vehicle.visits.map((v) => (
            <View
              key={v.id}
              testID={`visit-${v.id}`}
              style={{
                borderWidth: 2,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.md,
                padding: theme.spacing.md,
                gap: theme.spacing.sm,
              }}
            >
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSizes.body,
                  fontWeight: "700",
                }}
              >
                {`${t("visit.bloc")} ${String(v.bloc).padStart(2, "0")} · ${t("visit.apartment")} ${String(v.apartment).padStart(2, "0")}`}
              </Text>
              <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
                {`${t("visit.entry")} : ${formatDateTime(v.entry.at)} (${v.entry.guard.identifier})`}
              </Text>
              <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
                {v.exit
                  ? `${t("visit.exit")} : ${formatDateTime(v.exit.at)} (${v.exit.guard.identifier}) · ${formatSpan(v.entry.at, v.exit.at)}`
                  : `${t("visit.exit")} : ${t("visit.stillInside")}`}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {v.entry.offline || v.exit?.offline ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
                    {t("visit.offline")}
                  </Text>
                ) : null}
                {v.closedOnReentry ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
                    {t("visit.closedOnReentry")}
                  </Text>
                ) : null}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.lg }}>
                <MovementPhoto
                  movement={v.entry}
                  label={t("vehicle.photoEntry")}
                  onOpen={setViewing}
                  onDelete={(photoId) => setPending({ kind: "photo", photoId })}
                />
                {v.exit ? (
                  <MovementPhoto
                    movement={v.exit}
                    label={t("vehicle.photoExit")}
                    onOpen={setViewing}
                    onDelete={(photoId) => setPending({ kind: "photo", photoId })}
                  />
                ) : null}
              </View>
              <Button
                label={t("vehicle.deleteVisit")}
                variant="danger"
                onPress={() => setPending({ kind: "visit", visitId: v.id })}
                testID={`delete-visit-${v.id}`}
              />
            </View>
          ))}
        </>
      ) : null}
      <ConfirmDialog
        visible={pending !== null}
        title={pending ? t(dialog[pending.kind][0]) : ""}
        message={pending ? t(dialog[pending.kind][1]) : ""}
        confirmLabel={t("vehicle.confirmDelete")}
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPending(null)}
      />
      <PhotoViewer
        visible={viewing !== null}
        uri={viewing?.uri ?? null}
        missing={viewing?.missing}
        onClose={() => setViewing(null)}
      />
    </ScrollView>
  );
}
