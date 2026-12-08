import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";
import {
  ApartmentPicker,
  BlocPicker,
  Button,
  DataTableRow,
  DateRangePicker,
  ErrorBanner,
  FilterSheet,
  FlagBadge,
  TextField,
  useTheme,
  type DateRange,
} from "@visiteurs/mobile-core";
import type { ExportSearch } from "@visiteurs/contract";
import { apiErrorText } from "../api/errorText";
import { toVisitSearch } from "../api/monitoringApi";
import { useAdminSource } from "../fake/AdminSourceContext";
import type { GuardAccount } from "../fake/admin";
import { useMonitoringSource } from "../fake/MonitoringSourceContext";
import type { MonitoredVisit, SearchFilters, SearchFlag, SearchResult } from "../fake/monitoring";
import { formatDateTime, formatSpan } from "../format";
import { useT } from "../i18n";

const PAGE_SIZE = 20;
/** The plate filter needs at least 2 characters (draft contract: `plateContains` minLength 2). */
const PLATE_MIN = 2;

export interface SearchScreenProps {
  onOpenVehicle?: (vehicleId: string) => void;
  /** Exports the results of the applied search (006): its filters, without paging, and a summary. */
  onExport?: (search: ExportSearch, summary: string) => void;
}

interface Draft {
  bloc?: number;
  apartment?: number;
  guardId?: string;
  status?: "present" | "exited";
  presentHours: string;
  period: DateRange;
  exitPeriod: DateRange;
  flags: SearchFlag[];
}

const NO_PERIOD: DateRange = { from: null, to: null };
const EMPTY_DRAFT: Draft = {
  presentHours: "",
  period: NO_PERIOD,
  exitPeriod: NO_PERIOD,
  flags: [],
};
/** The typed end date is a day: the search runs until the end of that day. */
const endOfDay = (d: Date) => new Date(d.getTime() + 24 * 3_600_000 - 1);

function toFilters(plate: string, d: Draft): SearchFilters {
  const hours = Number.parseInt(d.presentHours, 10);
  const f: SearchFilters = { limit: PAGE_SIZE };
  if (plate.trim().length >= PLATE_MIN) f.plateContains = plate.trim();
  if (d.bloc !== undefined) f.bloc = d.bloc;
  if (d.apartment !== undefined) f.apartment = d.apartment;
  if (d.guardId) f.guardId = d.guardId;
  if (d.status) f.status = d.status;
  if (Number.isFinite(hours) && hours >= 1) f.presentForMoreThanHours = hours;
  if (d.period.from) f.enteredFrom = d.period.from;
  if (d.period.to) f.enteredTo = endOfDay(d.period.to);
  if (d.exitPeriod.from) f.exitedFrom = d.exitPeriod.from;
  if (d.exitPeriod.to) f.exitedTo = endOfDay(d.exitPeriod.to);
  if (d.flags.length > 0) f.flags = d.flags;
  return f;
}

/** Search over all passages (CDC §4.3, §4.4): plate, Bloc, Apartment, period, status, flags. */
export function SearchScreen({ onOpenVehicle, onExport }: SearchScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useMonitoringSource();
  const admin = useAdminSource();
  const [guards, setGuards] = useState<GuardAccount[]>([]);

  const [plate, setPlate] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<Draft>(EMPTY_DRAFT);
  const [sheet, setSheet] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [items, setItems] = useState<MonitoredVisit[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Ignores the answer of a search that a newer one has replaced.
  const latest = useRef(0);

  const run = useCallback(
    (filters: SearchFilters, append: boolean) => {
      const id = (latest.current += 1);
      void source.search(filters).then(
        (res) => {
          if (id !== latest.current) return;
          setError(null);
          setResult(res);
          setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        },
        (e: unknown) => {
          if (id === latest.current) setError(apiErrorText(e));
        },
      );
    },
    [source],
  );

  useEffect(() => {
    run(toFilters("", EMPTY_DRAFT), false);
  }, [run]);

  // Guards for the filter; a failure only hides the choice, the search still works.
  useEffect(() => {
    admin.listGuards().then(
      (list) => setGuards(list.items),
      () => undefined,
    );
  }, [admin]);

  const submit = (nextDraft: Draft) => {
    setApplied(nextDraft);
    run(toFilters(plate, nextDraft), false);
  };

  const toggleFlag = (flag: SearchFlag) =>
    setDraft((d) => ({
      ...d,
      flags: d.flags.includes(flag) ? d.flags.filter((f) => f !== flag) : [...d.flags, flag],
    }));

  const statusOptions = [
    { value: undefined, label: t("search.statusAny") },
    { value: "present" as const, label: t("search.statusPresent") },
    { value: "exited" as const, label: t("search.statusExited") },
  ];
  const flagOptions: { flag: SearchFlag; label: string }[] = [
    { flag: "without_photo", label: t("search.flagWithoutPhoto") },
    { flag: "nonstandard_plate", label: t("search.flagNonStandard") },
    { flag: "closed_on_reentry", label: t("search.flagClosedOnReentry") },
    { flag: "offline", label: t("search.flagOffline") },
  ];

  return (
    <View testID="search-screen" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
        >
          {t("search.title")}
        </Text>
        <TextField
          label={t("search.plate")}
          value={plate}
          onChangeText={setPlate}
          autoCapitalize="characters"
          returnKeyType="search"
          onSubmitEditing={() => submit(applied)}
          testID="search-plate"
        />
        <Button label={t("search.run")} onPress={() => submit(applied)} testID="search-run" />
        <Button
          label={t("search.filters")}
          variant="secondary"
          onPress={() => {
            setDraft(applied);
            setSheet(true);
          }}
          testID="search-filters"
        />
        <ErrorBanner message={error} testID="search-error" />
        {onExport && result && result.total > 0 ? (
          <Button
            label={t("search.export")}
            variant="secondary"
            onPress={() => {
              // An export covers every match: no paging.
              const filters = toVisitSearch(toFilters(plate, applied));
              delete filters.cursor;
              delete filters.limit;
              onExport(filters, t("search.total", { count: result.total }));
            }}
            testID="search-export"
          />
        ) : null}
        {result ? (
          <Text
            testID="search-total"
            style={{ color: theme.colors.textMuted, fontSize: theme.fontSizes.body }}
          >
            {t("search.total", { count: result.total })}
          </Text>
        ) : null}
      </View>

      <FlatList
        data={items}
        keyExtractor={(v) => v.id}
        initialNumToRender={PAGE_SIZE}
        ListEmptyComponent={
          result && result.total === 0 ? (
            <Text
              testID="search-empty"
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSizes.body,
                padding: theme.spacing.lg,
              }}
            >
              {t("search.empty")}
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <DataTableRow
            testID={`result-${item.id}`}
            title={item.plate}
            badges={
              <>
                {item.plateNonStandard ? <FlagBadge kind="nonStandardPlate" /> : null}
                {item.entry.withoutPhoto ? <FlagBadge kind="noPhoto" /> : null}
              </>
            }
            details={[
              { label: t("visit.bloc"), value: String(item.bloc).padStart(2, "0") },
              { label: t("visit.apartment"), value: String(item.apartment).padStart(2, "0") },
              { label: t("visit.entry"), value: formatDateTime(item.entry.at) },
              {
                label: t("visit.exit"),
                value: item.exit ? formatDateTime(item.exit.at) : t("visit.stillInside"),
              },
              ...(item.exit
                ? [{ label: t("visit.duration"), value: formatSpan(item.entry.at, item.exit.at) }]
                : []),
            ]}
            onPress={() => onOpenVehicle?.(item.vehicleId)}
          />
        )}
        ListFooterComponent={
          result?.nextCursor ? (
            <View style={{ padding: theme.spacing.lg }}>
              <Button
                label={t("search.more")}
                variant="secondary"
                onPress={() =>
                  run(
                    { ...toFilters(plate, applied), cursor: result.nextCursor ?? undefined },
                    true,
                  )
                }
                testID="search-more"
              />
            </View>
          ) : undefined
        }
      />

      <FilterSheet
        visible={sheet}
        title={t("search.filters")}
        onClose={() => setSheet(false)}
        onReset={() => setDraft(EMPTY_DRAFT)}
        onApply={() => {
          setSheet(false);
          submit(draft);
        }}
      >
        <BlocPicker
          value={draft.bloc ?? null}
          onChange={(bloc) => setDraft((d) => ({ ...d, bloc }))}
        />
        <ApartmentPicker
          value={draft.apartment ?? null}
          onChange={(apartment) => setDraft((d) => ({ ...d, apartment }))}
        />
        {guards.length > 0 ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
              {t("search.guard")}
            </Text>
            <Button
              label={t("search.guardAny")}
              variant={draft.guardId === undefined ? "primary" : "secondary"}
              onPress={() => setDraft((d) => ({ ...d, guardId: undefined }))}
              testID="guard-any"
            />
            {guards.map((g) => (
              <Button
                key={g.id}
                label={g.identifier}
                variant={draft.guardId === g.id ? "primary" : "secondary"}
                onPress={() => setDraft((d) => ({ ...d, guardId: g.id }))}
                testID={`guard-filter-${g.identifier}`}
              />
            ))}
          </View>
        ) : null}
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
            {t("search.status")}
          </Text>
          {statusOptions.map((o) => (
            <Button
              key={o.label}
              label={o.label}
              variant={draft.status === o.value ? "primary" : "secondary"}
              onPress={() => setDraft((d) => ({ ...d, status: o.value }))}
              testID={`status-${o.value ?? "any"}`}
            />
          ))}
        </View>
        <TextField
          label={t("search.presentHours")}
          keyboardType="number-pad"
          value={draft.presentHours}
          onChangeText={(presentHours) => setDraft((d) => ({ ...d, presentHours }))}
          testID="filter-present-hours"
        />
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
            {t("search.entryPeriod")}
          </Text>
          <DateRangePicker onChange={(period) => setDraft((d) => ({ ...d, period }))} />
        </View>
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
            {t("search.exitPeriod")}
          </Text>
          <DateRangePicker
            testID="exit-range"
            onChange={(exitPeriod) => setDraft((d) => ({ ...d, exitPeriod }))}
          />
        </View>
        <View style={{ gap: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.label }}>
            {t("search.flags")}
          </Text>
          {flagOptions.map((o) => (
            <Button
              key={o.flag}
              label={o.label}
              variant={draft.flags.includes(o.flag) ? "primary" : "secondary"}
              onPress={() => toggleFlag(o.flag)}
              testID={`flag-${o.flag}`}
            />
          ))}
        </View>
      </FilterSheet>
    </View>
  );
}
