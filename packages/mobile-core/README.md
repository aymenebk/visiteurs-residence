# @visiteurs/mobile-core

Shared mobile code for the two Android apps (Suivi Visiteurs in `apps/guard`, Gestion Visiteurs in
`apps/supervisor`): theme, French i18n, UI primitives, session storage and an idle timer.

- **Owner**: Samer. **Required reviewer**: Aymene (see `.github/CODEOWNERS`).
- Imported by the two apps only; the backend never imports it (platform-neutral code lives in
  `packages/contract`).
- Source is consumed as TypeScript (`"main": "src/index.ts"`), no build step.

## Setup

From the repository root:

```bash
npm install                 # installs all workspaces
npm run typecheck -w @visiteurs/mobile-core
npm test -w @visiteurs/mobile-core
```

Tests use Jest with the `jest-expo` preset and React Native Testing Library.

`react`, `react-native`, `expo-secure-store` and `expo-crypto` are peer dependencies. Both apps must
use the same Expo SDK (58) and the same React version (19.3.0): two copies of React in the
workspace break hooks.

## Usage

```tsx
import { ThemeProvider, Button, t } from "@visiteurs/mobile-core";

export default function App() {
  return (
    <ThemeProvider>
      <Button label={t("auth.login")} onPress={() => {}} />
    </ThemeProvider>
  );
}
```

Everything is exported from the package root (`src/index.ts`).

## Theme (`src/theme`)

- `ThemeProvider` follows the system light/dark setting; `scheme="light" | "dark"` forces one.
- `useTheme()` returns `{ scheme, colors, spacing, fontSizes, radii, minTouchTarget }`.
- `createTheme(scheme)`, `resolveScheme(systemValue)` (anything but `"dark"` gives light).
- Tokens: `lightColors`, `darkColors`, `spacing`, `fontSizes`, `radii`, `MIN_TOUCH_TARGET` (48 dp).
- Text, buttons and error banners keep a contrast ratio of at least 4.5:1 in both schemes (tested).

## i18n (`src/i18n`)

- French is the default; Arabic (`ar`) exists as an empty, partial catalogue and falls back to French
  key by key. `isRtl(locale)` is true for Arabic. No layout mirroring is implemented yet.
- `t(key, params?, locale?)` looks up a `MessageKey` and replaces `{name}` placeholders.
- `errorMessage(code, params?, locale?)` maps a server error `code` to a French message and never
  shows server text; unknown codes give a generic message.
- The error-code map is a **placeholder** based on `specs/001-auth-rbac/contracts/rbac-and-errors.md`.
  The final map built from `packages/contract` is task 001:T036.

## UI primitives (`src/ui`)

| Component            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`             | `variant`: `primary` (default), `secondary`, `danger`; `disabled`; at least 48 dp high                                                                                                                                                                                                                                                                                                                                                    |
| `TextField`          | Labelled input; `secureTextEntry`, `editable`, `returnKeyType`, `onSubmitEditing`                                                                                                                                                                                                                                                                                                                                                         |
| `PasswordField`      | `TextField` hidden by default, with a show/hide button (`<testID>-toggle`)                                                                                                                                                                                                                                                                                                                                                                |
| `ErrorBanner`        | Takes an already translated `message`; renders nothing when empty; announced as an alert                                                                                                                                                                                                                                                                                                                                                  |
| `LogoutButton`       | French "Se déconnecter" button, `testID="logout-button"`                                                                                                                                                                                                                                                                                                                                                                                  |
| `DataTableRow`       | List/search row: `title`, `details` (`label : value` lines), `badges`, optional `onPress`                                                                                                                                                                                                                                                                                                                                                 |
| `FilterSheet`        | Bottom-sheet modal around the filter fields: « Appliquer », « Réinitialiser », « Fermer » (`<testID>-apply/-reset/-close`)                                                                                                                                                                                                                                                                                                                |
| `DateRangePicker`    | Two typed `JJ/MM/AAAA` fields (no native picker); `onChange({ from, to })` with `to` at the end of its day, `null` for an empty/invalid field; shows an error for a bad date or an end before the start. `parseDate(text)` is exported                                                                                                                                                                                                    |
| `ConfirmDialog`      | Modal yes/no for deletions: `title`, `message`, `confirmLabel`, `destructive`, `onConfirm`, `onCancel`                                                                                                                                                                                                                                                                                                                                    |
| `PhotoViewer`        | Full-screen modal: `uri` (signed `fullUrl`) or `missing="deleted"` / `"none"` (« Photo supprimée » / « Sans photo »)                                                                                                                                                                                                                                                                                                                      |
| `OfflineBanner`      | Header strip: `offline`, `pendingCount`, `oldestAgeMinutes?`. Shows "Hors connexion" (danger colours), or "Synchronisation en cours" when online with items pending; nothing when online and empty. Alert, `testID="offline-banner"`                                                                                                                                                                                                      |
| `StatusPill`         | `status`: `pending`, `sending`, `synced`, `quarantined` (the 005 queue states); label in text, colour only for emphasis                                                                                                                                                                                                                                                                                                                   |
| `BigActionButton`    | Home-screen action (Entrée / Sortie), at least 88 dp high; `variant`, `disabled`                                                                                                                                                                                                                                                                                                                                                          |
| `PlateField`         | Plate input. Props `standard` and `confirmed`/`onConfirmedChange`: when `standard` is false it shows a warning and a confirmation checkbox (`<testID>-warning`, `<testID>-confirm`); editing the plate clears the confirmation. The app computes `standard` with `isStandardPlate(normalizePlate(value))` from `@visiteurs/contract` (this package does not import the contract at runtime)                                               |
| `BlocPicker`         | Blocs 01–11, `value: number \| null`, `onChange`; options `<testID>-<n>` (default `bloc-picker`)                                                                                                                                                                                                                                                                                                                                          |
| `ApartmentPicker`    | Apartments 01–42, same API (default `apartment-picker`)                                                                                                                                                                                                                                                                                                                                                                                   |
| `FlagBadge`          | `kind`: `noPhoto` ("Sans photo") or `nonStandardPlate` ("Plaque non standard")                                                                                                                                                                                                                                                                                                                                                            |
| `CallButton`         | `phone` (from `Bloc.representativePhone`): dials `tel:` through `Linking`, then calls `onCallStarted` (offer the optional call reason there). With no number it shows "Aucun numéro disponible pour ce bloc" and no button                                                                                                                                                                                                                |
| `PasswordRulesHint`  | Lists the rules (8+ characters, a letter, a digit) with ✓/✗ for the typed `password`                                                                                                                                                                                                                                                                                                                                                      |
| `PasswordChangeForm` | New password + confirmation (+ current password with `requireCurrent`); the button enables only when the rules are met and both match; `onSubmit({ currentPassword?, newPassword })`, `errorMessage`, `submitting`, `submitLabel`. Test IDs `password-change-{current,new,confirm,submit}`. The rules come from `checkPasswordRules`, a **temporary local copy** of the 004 policy until 004:T010 uses `passwordPolicy` from the contract |

## Session (`src/session`)

- `SessionStore(storage, generateId)`: `load()` (call once at startup; reads the token and creates the
  `deviceId` on first launch), `getToken()`, `getDeviceId()`, `setToken()`, `clear()`.
- `onUnauthorized(listener)` registers the global session-ended handler (returns an unsubscribe).
  The API layer calls `handleError(code)` on authenticated errors: for `UNAUTHENTICATED`,
  `SESSION_EXPIRED` and `SESSION_REVOKED` it clears the token and notifies listeners; other codes are
  ignored.
- `createSessionStore()` builds the production store (Android Keystore through `expo-secure-store`,
  `expo-crypto` UUID). `createMemoryStorage()` is the in-memory store used in tests.
- `resolveApiConfig(env)` returns `{ mode, baseUrl }` from `EXPO_PUBLIC_API` (`mock` by default or
  `real`), `EXPO_PUBLIC_API_URL` (required for `real`) and `EXPO_PUBLIC_MOCK_URL`. The default mock URL
  `http://10.0.2.2:4010` is a placeholder until the contract mock fixes its port.
- Nothing here calls the API yet: the typed client arrives with the contract (001:T001).

## Idle timer (`src/idle`)

- `IdleTimer({ timeoutMs, onIdle })`: `start()`, `touch()` (restarts only if running), `stop()`,
  `setTimeoutMs()`. `onIdle` fires once.
- `IdleGuard`: wraps the signed-in UI and calls `touch()` on every user touch (capture phase).
  `timeoutSeconds` is meant to come from `idleTimeoutSeconds` in the login response; the timer is off
  while it is `undefined`. Background requests must not reset it.
