# Suivi Visiteurs (`apps/guard`)

Guard Android app. Owner: Aymene. Expo SDK 58, development builds, expo-router (React Navigation).

| Command (from the repo root) | What it does |
|---|---|
| `npm run android -w @visiteurs/guard -- --api=mock` | Prebuild (if needed), build and install the development build on an emulator/device |
| `npm run start -w @visiteurs/guard -- --api=real` | Start Metro for the installed development build |
| `npm run prebuild -w @visiteurs/guard` | Regenerate `android/` (not committed) |
| `npm run typecheck -w @visiteurs/guard` | TypeScript strict (extends `tsconfig.base.json`) |
| `npm test -w @visiteurs/guard` | Jest (jest-expo) + React Native Testing Library |

`--api=mock|real` (default `mock`) sets `EXPO_PUBLIC_API`. With `real`, set `EXPO_PUBLIC_API_URL`; the mock
URL can be overridden with `EXPO_PUBLIC_MOCK_URL`. Read them with `resolveApiConfig(readApiEnv())` from
`src/config.ts` (same variables as `@visiteurs/mobile-core`; the local copy goes once it is merged).

Requires Android SDK + JDK for local builds.

## Screens and routes (expo-router)

| Route | File | Screen |
|---|---|---|
| `/` | `app/index.tsx` | redirects to `/login` |
| `/login` | `app/login/index.tsx` | `src/screens/LoginScreen.tsx`: identifier + password (T015; API in T032) |
| `/home` | `app/(home)/home.tsx` | `src/screens/HomeScreen.tsx`: large Entrée / Sortie (T016; flows in 002) |

Every signed-in screen goes in `app/(home)/`: its layout adds `GuardHeader` (signed-in guard +
logout, FR-004) on all of them. Texts are French, from `src/i18n.ts` merged with `mobile-core`'s
catalogue; theme (light/dark) from `mobile-core`. Screen components live in `src/`, not `app/`,
because expo-router turns every file in `app/` into a route.
