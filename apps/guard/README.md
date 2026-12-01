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

Requires Android SDK + JDK for local builds. Screens built on `packages/mobile-core` (Login T015,
Home T016) are not part of the scaffold.
