import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { FlagBadge, PhotoViewer, useTheme } from "@visiteurs/mobile-core";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import type { MonitoredMovement, VehicleHistory } from "../fake/monitoring";
import { formatDateTime, formatSpan } from "../format";
import { useT } from "../i18n";

export interface VehicleHistoryScreenProps {
  vehicleId: string;
}

interface Viewing {
  uri: string | null;
  missing: "deleted" | "none";
}

/** One movement's photo: thumbnail that opens the full photo, or why there is none. */
function MovementPhoto({
  movement,
  label,
  onOpen,
}: {
  movement: MonitoredMovement;
  label: string;
  onOpen: (v: Viewing) => void;
}) {
  const theme = useTheme();
  const t = useT();
  if (movement.photo) {
    const { thumbUrl, fullUrl } = movement.photo;
    return (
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
export function VehicleHistoryScreen({ vehicleId }: VehicleHistoryScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useMonitoringSource();
  const [vehicle, setVehicle] = useState<VehicleHistory | null | undefined>(undefined);
  const [viewing, setViewing] = useState<Viewing | null>(null);

  useEffect(() => {
    let cancelled = false;
    void source.getVehicle(vehicleId).then((v) => {
      if (!cancelled) setVehicle(v);
    });
    return () => {
      cancelled = true;
    };
  }, [source, vehicleId]);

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
      {vehicle === null ? (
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
                />
                {v.exit ? (
                  <MovementPhoto
                    movement={v.exit}
                    label={t("vehicle.photoExit")}
                    onOpen={setViewing}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </>
      ) : null}
      <PhotoViewer
        visible={viewing !== null}
        uri={viewing?.uri ?? null}
        missing={viewing?.missing}
        onClose={() => setViewing(null)}
      />
    </ScrollView>
  );
}
