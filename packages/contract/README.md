# @visiteurs/contract

The shared API contract (research 001 PWD-3): the single TypeScript source used by the backend and
both apps. **Batch 1 (001 + 002) is frozen as 1.0.0; batch 2 (003 + 004 + 005) as 1.1.0; batch 3 (006) as 1.2.0.** Any change needs the
agreement of all three developers (CODEOWNERS) and must be additive.

## What is in it

| File | Content |
|---|---|
| `src/auth.ts` | 001 schemas: guard and supervisor login, `SessionInfo`, `LoginResponse` |
| `src/visits.ts`, `src/blocs.ts`, `src/calls.ts` | 002 schemas: lookup, entry, exit, present list, Blocs, calls, `Quarantined` |
| `src/monitoring.ts` | 003 schemas: dashboard summary, search, vehicle history with photo links, review items |
| `src/admin.ts` | 004 schemas: `passwordPolicy`, guard accounts, own password change, Bloc update, `normalizePhone` |
| `src/quarantine.ts` | 005 schema: quarantined item detail (002's endpoints are reused unchanged) |
| `src/exports.ts` | 006 schemas: export request (003's `VisitSearch` without paging), `ExportJob`, signed file query |
| `src/plates.ts` | `normalizePlate`, `isStandardPlate` — tested against every row of `specs/002-vehicle-entry-exit/contracts/plate-cases.md` |
| `src/errors.ts` | `Problem` (RFC 9457) and the error codes |
| `src/routes.ts` | the route table: operationId, method, path, roles, request, responses |
| `src/permissions.ts` | deny-by-default permission table derived from the routes; `isAllowed()`, `findRoute()`, `isAllowedWhenRestricted()`, `toFastifyPath()` / `fromFastifyPath()` |
| `src/client.ts` | typed `fetch` client: `createApiClient({ baseUrl, getToken })` |
| `src/openapi.ts` → `openapi.json` | the generated OpenAPI 3.1 document (`npm run openapi:generate -w packages/contract`) |

## Using the client (apps)

```ts
import { ApiError, NetworkError, createApiClient } from "@visiteurs/contract";

const api = createApiClient({ baseUrl: "http://localhost:4010", getToken: () => session.token });
try {
  const result = await api.registerEntry({ data, photo }, { userInteraction: true });
} catch (e) {
  if (e instanceof ApiError) showMessage(e.problem.code); // French text from mobile-core
  if (e instanceof NetworkError) showMessage(e.code); // NETWORK_UNREACHABLE
}
```

- Pass `{ userInteraction: true }` only for requests triggered by a user action (research 001 R-3);
  background refreshes must not keep the Responsable's session alive.
- Photos: a `Blob`, or React Native's `{ uri, name, type: "image/jpeg" }`.

## Mock server (develop the apps before the backend exists)

```bash
npm run mock          # http://localhost:4010/v1 — point the apps at it with --api=mock
npm run mock:rich     # same, with the 60-day history and flagged items of 003 (supervisor app)
```

Same contract and rules as the backend (lockout, throttling, sessions, idle logout), in memory.
Scenario accounts: `g01` / `Gardien01` (normal), `g02` / `Gardien02` (4 failures: the next wrong
password locks it), `glocked` (locked 15 min), Responsable `Responsable01` (idle timeout shortened to
60 s). Mock-only controls, never in the real backend:

| Request | Effect |
|---|---|
| `POST /v1/__mock/reset` | back to the scenarios above |
| `POST /v1/__mock/clock?advance=N` | move the mock clock N seconds forward (lock end, idle logout, expiry) |
| `POST /v1/__mock/revoke?guard=g01` | end g01's sessions, as a password change would |

Feature modules live in `mock/` (`auth.ts` for 001); 002's routes are added in `mock/visits.ts`
(002:T010).

## Contract suites (same tests against the mock and the backend)

```bash
npm run test:contract -- --target=mock                                   # in-process mock (CI)
npm run test:contract -- --target=real --base-url=http://localhost:3000  # after db:migrate + db:seed
```

Tests that need the mock's clock or revoke controls are skipped with `--target=real`; the backend
covers those cases in its own integration tests.

## Conventions

- Paths write parameters as `{name}` (`/vehicles/{vehicleId}`); Fastify uses `:name`. Register
  routes with `toFastifyPath(route.path)` and look them up with `findRoute(method, url)`, which
  accepts both forms, so the role check also covers routes with parameters.
- `signed-url` routes (photo files) take no bearer token: the handler checks the signature.
- `allowedWhenRestricted` routes stay reachable while `mustChangePassword` restricts a session
  (004): session, logout, own password change.

- **Response enums are open** (`Problem.code`, `role`, `status`…): unknown values must be handled as
  a generic case, so later features can add values without breaking older apps.
- Responses ignore unknown fields; requests are strict (unknown fields are refused).
- Relative imports have no file extension (like `mobile-core`), for Metro and Jest. The backend
  imports this package through `tsx`/Vitest, with `"moduleResolution": "Bundler"`.

## Checks (run in CI by `npm test`)

- every row of `plate-cases.md` (+ idempotence and "same vehicle" equivalences);
- the routes match the frozen design files `specs/001-auth-rbac/contracts/auth.openapi.yaml` and
  `specs/002-vehicle-entry-exit/contracts/visits.openapi.yaml` (paths, operationIds, roles, statuses);
- the committed `openapi.json` is up to date.

## Export file formats (006)

An export is a background job: `POST /v1/exports` answers `202` with an `ExportJob`; poll
`GET /v1/exports/{exportId}` (progress in `doneRows` / `totalRows`) until `status` is `done`, then
download `download.url` — a signed link, valid 10 minutes, that takes **no bearer token**
(`GET /v1/export-files/{exportId}?exp=…&sig=…`). At most 3 jobs are queued or running at once (a 4th
gets `409 EXPORT_QUEUE_FULL`); a finished file and its job disappear after 1 hour, or as soon as the
Responsable deletes them (`EXPORT_NOT_FOUND` afterwards). Exports hold data only, **never photos**.

The file is the rows of the search (same filters as `POST /v1/visits/search`, every match, no paging),
read as one consistent snapshot. Dates are `AAAA-MM-JJ HH:MM` in the residence's time zone
(`RESIDENCE_TIMEZONE`); the status is written in French (« présent » / « sorti »).

### CSV (`text/csv; charset=utf-8`)

Built to open correctly in Excel with French regional settings (research 006 D-3):

- UTF-8 **with a BOM** (`EF BB BF`), so accents and Arabic text are read correctly;
- separator `;`, line endings CRLF, **every field quoted**, `"` doubled; no `sep=;` line (Excel would
  then ignore the BOM);
- **formula guard**: a value starting with `=`, `+`, `-`, `@`, a tab or a CR is prefixed with `'`;
- lines 1–2: `Export du;<date>` and `Filtres;<filters in plain French>`, then an empty line, then the
  column header: `Matricule;Bloc;Appartement;Entrée;Sortie;Gardien entrée;Gardien sortie;Statut`.

Known limit: Excel with English regional settings shows a `;` file in one column (Data → From Text
fixes it); the export screen's help says so.

### PDF (`application/pdf`)

A4 landscape, generated on the server: a title, the production date, the filters, then the table
with the same columns as the CSV, with page numbers. Fonts with French and Arabic coverage are
bundled, so plates and guard names in either script print correctly.

### Download

Both files are sent as attachments (`Content-Disposition`) named
`passages_AAAA-MM-JJ_HHMM.csv` / `.pdf`, as given in `download.fileName`.
