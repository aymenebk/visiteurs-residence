import { BigActionButton, Button, ErrorBanner, FlagBadge, useTheme } from "@visiteurs/mobile-core";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import type { ExitFlow } from "../../exit/useExitFlow";
import { useT } from "../../i18n";
import { formatDateTime, twoDigits } from "../../vehicles/format";
import { DataFromNote } from "../DataFromNote";
import { VisitCard } from "../VisitCard";

/**
 * Exit details (002:T022): the open visit with Bloc, Apartment, entry time and history before the
 * guard confirms (FR-013, US2-1); without an open visit, a warning and the « sortie sans entrée »
 * choice (FR-015, US2-4/5).
 */
export function ExitDetailsStep({ flow, onCancel }: { flow: ExitFlow; onCancel: () => void }) {
  const theme = useTheme();
  const t = useT();
  const { state } = flow;
  const { lookup } = state;
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  const record = lookup.status === "open" || lookup.status === "noOpen" ? lookup.record : null;

  return (
    <ScrollView
      testID="exit-details-step"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      <Text
        testID="exit-plate-validated"
        style={[text, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}
      >
        {state.plate}
      </Text>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
        {state.withoutPhoto ? <FlagBadge kind="noPhoto" /> : null}
        {state.plate !== null && !flow.standard ? <FlagBadge kind="nonStandardPlate" /> : null}
      </View>
      <Button
        label={t("guard.entry.editPlate")}
        variant="secondary"
        onPress={flow.editPlate}
        testID="exit-edit-plate"
      />

      {lookup.status === "loading" ? (
        <View style={{ flexDirection: "row", gap: theme.spacing.sm, alignItems: "center" }}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={muted}>{t("guard.entry.lookupLoading")}</Text>
        </View>
      ) : null}
      {lookup.status === "error" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <ErrorBanner message={lookup.message} testID="exit-lookup-error" />
          <Button label={t("guard.entry.retry")} onPress={flow.retryLookup} />
        </View>
      ) : null}

      {lookup.status === "open" || lookup.status === "noOpen" ? (
        <DataFromNote at={lookup.dataFrom} />
      ) : null}
      {lookup.status === "open" ? (
        <View testID="exit-open-visit" style={{ gap: theme.spacing.sm }}>
          <Text style={[text, { fontWeight: "700" }]}>
            {t("guard.exit.inside", { at: formatDateTime(lookup.visit.entry.at) })}
          </Text>
          <Text style={text}>
            {t("guard.exit.destination", {
              bloc: twoDigits(lookup.visit.bloc),
              apartment: twoDigits(lookup.visit.apartment),
              guard: lookup.visit.entry.guard.identifier,
            })}
          </Text>
          <ErrorBanner message={state.sendMessage} testID="exit-send-error" />
          <BigActionButton
            label={state.sending ? t("guard.exit.sending") : t("guard.exit.confirm")}
            onPress={() => void flow.confirmExit()}
            disabled={state.sending}
            testID="exit-confirm"
          />
        </View>
      ) : null}

      {lookup.status === "noOpen" ? (
        <View
          testID="exit-no-open"
          style={{
            gap: theme.spacing.sm,
            padding: theme.spacing.md,
            borderRadius: theme.radii.md,
            borderWidth: 2,
            borderColor: theme.colors.danger,
            backgroundColor: theme.colors.dangerSurface,
          }}
        >
          <Text style={[text, { fontWeight: "700", color: theme.colors.danger }]}>
            {t("guard.exit.noOpen")}
          </Text>
          <Text style={text}>
            {lookup.record ? t("guard.exit.noOpenKnown") : t("guard.exit.noOpenUnknown")}
          </Text>
          <Text style={muted}>{t("guard.exit.withoutEntryHint")}</Text>
          <ErrorBanner message={state.sendMessage} testID="exit-send-error" />
          <Button
            label={state.sending ? t("guard.exit.sending") : t("guard.exit.recordWithoutEntry")}
            onPress={() => void flow.recordWithoutEntry()}
            disabled={state.sending}
            testID="exit-without-entry"
          />
          <Button
            label={t("guard.exit.cancel")}
            variant="secondary"
            onPress={onCancel}
            testID="exit-cancel"
          />
        </View>
      ) : null}

      {record && record.history.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={muted}>{t("guard.entry.history", { count: record.history.length })}</Text>
          {record.history.map((visit) => (
            <VisitCard key={visit.id} visit={visit} testID={`exit-history-${visit.id}`} />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
