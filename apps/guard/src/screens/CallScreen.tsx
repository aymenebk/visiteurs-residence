import type { Bloc } from "@visiteurs/contract";
import { Button, CallButton, ErrorBanner, TextField, useTheme } from "@visiteurs/mobile-core";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import type { CallStatus } from "../calls/hooks";
import { useT, type AppMessageKey } from "../i18n";
import { twoDigits } from "../vehicles/format";

/** Contract limit of `CallRequest.reason`. */
export const REASON_MAX = 200;

const QUICK_REASONS: AppMessageKey[] = [
  "guard.call.reason.expected",
  "guard.call.reason.delivery",
  "guard.call.reason.parking",
];

export interface CallScreenProps {
  blocNumber: number;
  /** The Bloc as just fetched from the server; null while loading or if absent. */
  bloc: Bloc | null;
  loading: boolean;
  loadMessage: string | null;
  /** Plate of the vehicle the call is about, when opened from its record. */
  plate?: string;
  reason: string;
  onReasonChange: (reason: string) => void;
  /** The dialer has opened: record the call now (FR-021). */
  onCallStarted: () => void;
  callStatus: CallStatus;
  /** The saved call is waiting in the phone's queue (005:T016), not yet on the server. */
  callQueued?: boolean;
  callMessage: string | null;
  onRetry: () => void;
  /** Replaces `Linking.openURL`, for tests. */
  openUrl?: (url: string) => Promise<unknown>;
}

/**
 * Call a Bloc representative (002:T024, FR-018, FR-019). The number is the one just fetched from
 * the server, never a cached copy (constitution II). The optional reason is typed before calling
 * so the call and its reason are recorded in one request; « aucun numéro disponible » when the
 * Bloc has no representative (spec edge case).
 */
export function CallScreen(props: CallScreenProps) {
  const theme = useTheme();
  const t = useT();
  const { bloc, loading } = props;
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };

  return (
    <ScrollView
      testID="call-screen"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      <Text style={[text, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}>
        {t("guard.call.title", { bloc: twoDigits(props.blocNumber) })}
      </Text>
      {props.plate ? (
        <Text testID="call-plate" style={text}>
          {t("guard.call.vehicle", { plate: props.plate })}
        </Text>
      ) : null}
      <ErrorBanner message={props.loadMessage} testID="call-load-error" />

      {loading && !bloc ? (
        <ActivityIndicator testID="call-loading" size="large" color={theme.colors.primary} />
      ) : null}
      {!loading && !bloc && !props.loadMessage ? (
        <Text style={text}>
          {t("guard.call.unknownBloc", { bloc: twoDigits(props.blocNumber) })}
        </Text>
      ) : null}

      {bloc ? (
        <>
          {bloc.representativePhone ? (
            <View style={{ gap: theme.spacing.xs }}>
              <Text testID="call-representative" style={text}>
                {bloc.representativeName
                  ? t("guard.call.representative", { name: bloc.representativeName })
                  : t("guard.call.unnamed")}
              </Text>
              <Text testID="call-phone" style={muted}>
                {t("guard.call.phone", { phone: bloc.representativePhone })}
              </Text>
            </View>
          ) : null}

          {bloc.representativePhone && props.callStatus === "idle" ? (
            <View style={{ gap: theme.spacing.sm }}>
              <TextField
                label={t("guard.call.reason")}
                value={props.reason}
                onChangeText={(v) => props.onReasonChange(v.slice(0, REASON_MAX))}
                maxLength={REASON_MAX}
                autoCapitalize="sentences"
                testID="call-reason"
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {QUICK_REASONS.map((key) => (
                  <Button
                    key={key}
                    label={t(key)}
                    variant="secondary"
                    onPress={() => props.onReasonChange(t(key))}
                    testID={`call-reason-${key.split(".").pop() ?? key}`}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <CallButton
            phone={bloc.representativePhone}
            onCallStarted={props.onCallStarted}
            {...(props.openUrl && { openUrl: props.openUrl })}
          />
        </>
      ) : null}

      {props.callStatus === "saving" ? <Text style={muted}>{t("guard.call.saving")}</Text> : null}
      {props.callStatus === "saved" ? (
        <Text testID="call-saved" style={text}>
          {t(props.callQueued ? "guard.call.savedOffline" : "guard.call.saved")}
        </Text>
      ) : null}
      {props.callStatus === "error" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <ErrorBanner
            message={t("guard.call.notSaved", { message: props.callMessage ?? "" })}
            testID="call-save-error"
          />
          <Button label={t("guard.call.retry")} onPress={props.onRetry} testID="call-retry" />
        </View>
      ) : null}
    </ScrollView>
  );
}
