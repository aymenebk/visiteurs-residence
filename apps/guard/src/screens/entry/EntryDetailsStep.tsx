import {
  ApartmentPicker,
  BlocPicker,
  Button,
  ErrorBanner,
  FlagBadge,
  useTheme,
} from "@visiteurs/mobile-core";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import type { EntryFlow } from "../../entry/useEntryFlow";
import { useT } from "../../i18n";
import { VisitCard } from "../VisitCard";

/**
 * Destination (002:T020, US1-3, US3-1/2): a known vehicle shows its history and has its last
 * Bloc/Apartment preselected; a first visit must choose both (FR-007). Bloc 01–11 and Apartment
 * 01–42 are the only choices offered (FR-008).
 */
export function EntryDetailsStep({ flow }: { flow: EntryFlow }) {
  const theme = useTheme();
  const t = useT();
  const { state } = flow;
  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  const nonStandard = state.plate !== null && !flow.standard;

  return (
    <ScrollView
      testID="entry-details-step"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      <Text
        testID="entry-plate-validated"
        style={[text, { fontSize: theme.fontSizes.title, fontWeight: "700" }]}
      >
        {state.plate}
      </Text>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
        {state.withoutPhoto ? <FlagBadge kind="noPhoto" /> : null}
        {nonStandard ? <FlagBadge kind="nonStandardPlate" testID="entry-flag-nonstandard" /> : null}
      </View>
      <Button
        label={t("guard.entry.editPlate")}
        variant="secondary"
        onPress={flow.editPlate}
        testID="entry-edit-plate"
      />

      {state.lookup.status === "loading" ? (
        <View style={{ flexDirection: "row", gap: theme.spacing.sm, alignItems: "center" }}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={muted}>{t("guard.entry.lookupLoading")}</Text>
        </View>
      ) : null}
      {state.lookup.status === "error" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <ErrorBanner message={state.lookup.message} testID="entry-lookup-error" />
          <Button label={t("guard.entry.retry")} onPress={flow.retryLookup} />
        </View>
      ) : null}
      {state.lookup.status === "known" ? (
        <Text testID="entry-known" style={text}>
          {t("guard.entry.known")}
        </Text>
      ) : null}
      {state.lookup.status === "new" ? (
        <Text testID="entry-new" style={text}>
          {t("guard.entry.new")}
        </Text>
      ) : null}

      {state.lookup.status === "known" || state.lookup.status === "new" ? (
        <>
          <BlocPicker value={state.bloc} onChange={flow.setBloc} testID="entry-bloc" />
          <ApartmentPicker
            value={state.apartment}
            onChange={flow.setApartment}
            testID="entry-apartment"
          />
          <ErrorBanner message={state.sendMessage} testID="entry-send-error" />
          {state.bloc === null || state.apartment === null ? (
            <Text style={muted}>{t("guard.entry.missing")}</Text>
          ) : null}
          <Button
            label={state.sending ? t("guard.entry.sending") : t("guard.entry.send")}
            onPress={() => void flow.send()}
            disabled={!flow.canSend}
            testID="entry-send"
          />
        </>
      ) : null}

      {state.lookup.status === "known" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={muted}>
            {t("guard.entry.history", { count: state.lookup.record.history.length })}
          </Text>
          {state.lookup.record.history.map((visit) => (
            <VisitCard key={visit.id} visit={visit} testID={`entry-history-${visit.id}`} />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
