import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  PasswordChangeForm,
  useTheme,
} from "@visiteurs/mobile-core";
import { useAdminSource } from "../../fake/AdminSourceContext";
import type { GuardAccount, GuardList } from "../../fake/admin";
import { formatDate, formatTime } from "../../format";
import { useT, type AppMessageKey } from "../../i18n";
import { adminErrorKey } from "../errors";

export interface GuardDetailScreenProps {
  guardId: string;
}

/**
 * One guard account and its actions: reset the password (the guard must change it at next login),
 * deactivate (with a warning for the last active guard), reactivate, unlock (US1, US3, US5).
 */
export function GuardDetailScreen({ guardId }: GuardDetailScreenProps) {
  const theme = useTheme();
  const t = useT();
  const source = useAdminSource();
  const [list, setList] = useState<GuardList | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<AppMessageKey | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => source.listGuards().then(setList), [source]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const guard: GuardAccount | undefined = list?.items.find((g) => g.id === guardId);

  /** Runs an action, then reloads; shows `done` on success or the French error on failure. */
  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await action();
      setNotice(done);
      await reload();
    } catch (e) {
      setError(adminErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  if (list && !guard) {
    return (
      <View testID="guard-detail" style={{ padding: theme.spacing.lg }}>
        <Text
          testID="guard-not-found"
          style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}
        >
          {t("admin.guard.notFound")}
        </Text>
      </View>
    );
  }

  const lastActive = guard?.active === true && list?.activeCount === 1;
  const row = (label: string, value: string) => (
    <Text style={{ color: theme.colors.text, fontSize: theme.fontSizes.body }}>
      {`${label} : ${value}`}
    </Text>
  );

  return (
    <ScrollView
      testID="guard-detail"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}
    >
      {guard ? (
        <>
          <Text
            accessibilityRole="header"
            testID="guard-identifier"
            style={{ color: theme.colors.text, fontSize: theme.fontSizes.title, fontWeight: "700" }}
          >
            {guard.identifier}
          </Text>
          <View style={{ gap: theme.spacing.xs }}>
            {row(
              t("admin.guard.state"),
              guard.active ? t("admin.guard.active") : t("admin.guard.inactive"),
            )}
            {guard.lock.locked && guard.lock.lockedUntil
              ? row(
                  t("admin.guard.state"),
                  t("admin.guard.locked", { time: formatTime(guard.lock.lockedUntil) }),
                )
              : null}
            {guard.lock.failedCount > 0
              ? row(t("auth.login"), t("admin.guard.failed", { count: guard.lock.failedCount }))
              : null}
            {guard.mustChangePassword ? row(t("auth.password"), t("admin.guard.mustChange")) : null}
            {row(t("admin.guard.createdAt"), formatDate(guard.createdAt))}
            {guard.deactivatedAt
              ? row(t("admin.guard.deactivatedAt"), formatDate(guard.deactivatedAt))
              : null}
          </View>

          <ErrorBanner message={error ? t(error) : null} testID="guard-error" />
          {notice ? (
            <Text
              testID="guard-notice"
              accessibilityLiveRegion="polite"
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSizes.body,
                fontWeight: "600",
              }}
            >
              {notice}
            </Text>
          ) : null}

          {guard.lock.locked ? (
            <Button
              label={t("admin.guard.unlock")}
              disabled={busy}
              onPress={() =>
                void run(() => source.unlockGuard(guard.id), t("admin.guard.unlocked"))
              }
              testID="guard-unlock"
            />
          ) : null}

          {guard.active ? (
            <Button
              label={t("admin.guard.resetPassword")}
              variant="secondary"
              onPress={() => setShowReset((v) => !v)}
              testID="guard-reset-toggle"
            />
          ) : null}
          {showReset && guard.active ? (
            <PasswordChangeForm
              testID="guard-reset"
              submitLabel={t("admin.guard.resetSubmit")}
              submitting={busy}
              onSubmit={({ newPassword }) => {
                setShowReset(false);
                void run(
                  () => source.setGuardPassword(guard.id, newPassword),
                  t("admin.guard.resetDone"),
                );
              }}
            />
          ) : null}

          {guard.active ? (
            <Button
              label={t("admin.guard.deactivate")}
              variant="danger"
              disabled={busy}
              onPress={() => setConfirmDeactivate(true)}
              testID="guard-deactivate"
            />
          ) : (
            <Button
              label={t("admin.guard.reactivate")}
              disabled={busy}
              onPress={() =>
                void run(() => source.reactivateGuard(guard.id), t("admin.guard.reactivated"))
              }
              testID="guard-reactivate"
            />
          )}

          <ConfirmDialog
            visible={confirmDeactivate}
            destructive
            title={t("admin.guard.deactivateTitle")}
            message={
              t("admin.guard.deactivateMessage", { identifier: guard.identifier }) +
              (lastActive ? `\n\n${t("admin.guard.deactivateLast")}` : "")
            }
            confirmLabel={t("admin.guard.deactivate")}
            onCancel={() => setConfirmDeactivate(false)}
            onConfirm={() => {
              setConfirmDeactivate(false);
              void run(() => source.deactivateGuard(guard.id), t("admin.guard.deactivated"));
            }}
          />
        </>
      ) : null}
    </ScrollView>
  );
}
