import type { VehicleRecord } from "@visiteurs/contract";
import { Button, ErrorBanner, useTheme } from "@visiteurs/mobile-core";
import { ActivityIndicator, FlatList, Text, View } from "react-native";

import { useT } from "../i18n";
import type { RecordState } from "../vehicles/hooks";
import { twoDigits } from "../vehicles/format";
import { DataFromNote } from "./DataFromNote";
import { VisitCard } from "./VisitCard";

export interface VehicleRecordScreenProps {
  plate: string;
  state: RecordState;
  onRetry?: () => void;
  /** Calls the representative of the visited Bloc (002:T024, FR-018). */
  onCall?: (bloc: number, vehicleId: string) => void;
}

/**
 * Vehicle record (002:T023, FR-016, US5-1/2): plate, status (présent / sorti), last Bloc/Apartment
 * and the full history, most recent first, with a button to call the visited Bloc (T024).
 */
export function VehicleRecordScreen({ plate, state, onRetry, onCall }: VehicleRecordScreenProps) {
  const theme = useTheme();
  const t = useT();
  const page = { flex: 1, backgroundColor: theme.colors.background };

  if (state.status === "loading") {
    return (
      <View testID="vehicle-loading" style={[page, { justifyContent: "center" }]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }
  if (state.status !== "loaded") {
    return (
      <View style={[page, { padding: theme.spacing.lg, gap: theme.spacing.md }]}>
        {state.status === "notFound" ? (
          <>
            <Text
              testID="vehicle-not-found"
              style={{ color: theme.colors.text, fontSize: theme.fontSizes.title }}
            >
              {t("guard.vehicle.notFound", { plate })}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}>
              {t("guard.vehicle.notFoundHint")}
            </Text>
          </>
        ) : (
          <>
            <ErrorBanner message={state.message} testID="vehicle-error" />
            <Button label={t("guard.vehicle.retry")} onPress={() => onRetry?.()} />
          </>
        )}
      </View>
    );
  }

  const { record } = state;
  return (
    <FlatList
      testID="vehicle-record"
      style={page}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
      data={record.history}
      keyExtractor={(v) => v.id}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          <DataFromNote at={state.dataFrom} />
          <RecordHeader record={record} onCall={onCall} />
        </View>
      }
      renderItem={({ item }) => <VisitCard visit={item} testID={`history-${item.id}`} />}
    />
  );
}

function RecordHeader({
  record,
  onCall,
}: {
  record: VehicleRecord;
  onCall?: VehicleRecordScreenProps["onCall"];
}) {
  const theme = useTheme();
  const t = useT();
  const present = record.status === "present";
  const statusLabel = present
    ? t("guard.vehicle.status.present")
    : record.status === "exited"
      ? t("guard.vehicle.status.exited")
      : t("guard.vehicle.status.unknown");
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Text
        testID="vehicle-plate"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
      >
        {record.plate}
      </Text>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
        <Badge
          label={statusLabel}
          testID="vehicle-status"
          background={present ? theme.colors.primary : theme.colors.surface}
          color={present ? theme.colors.onPrimary : theme.colors.text}
        />
        {record.plateNonStandard ? (
          <Badge
            label={t("guard.vehicle.nonStandard")}
            testID="vehicle-nonstandard"
            background={theme.colors.dangerSurface}
            color={theme.colors.danger}
          />
        ) : null}
      </View>
      <Text
        testID="vehicle-last-destination"
        style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}
      >
        {t("guard.vehicle.lastDestination", {
          bloc: twoDigits(record.lastDestination.bloc),
          apartment: twoDigits(record.lastDestination.apartment),
        })}
      </Text>
      {onCall ? (
        <Button
          label={t("guard.vehicle.call", { bloc: twoDigits(record.lastDestination.bloc) })}
          onPress={() => onCall(record.lastDestination.bloc, record.vehicleId)}
          testID="vehicle-call"
        />
      ) : null}
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.label }}>
        {t("guard.vehicle.history", { count: record.history.length })}
      </Text>
    </View>
  );
}

/** Replaced by mobile-core's FlagBadge when it lands (002:T008). */
function Badge(props: { label: string; background: string; color: string; testID?: string }) {
  const theme = useTheme();
  return (
    <Text
      testID={props.testID}
      style={{
        backgroundColor: props.background,
        color: props.color,
        fontSize: theme.fontSizes.label,
        fontWeight: "600",
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radii.md,
        overflow: "hidden",
      }}
    >
      {props.label}
    </Text>
  );
}
