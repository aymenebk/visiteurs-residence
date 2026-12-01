# Quickstart & Validation: 003 Monitoring, Search & History

Setup as in [001 quickstart](../001-auth-rbac/quickstart.md). Contract: [contracts/](contracts/).

## Automated checks

| Command | Proves |
|---|---|
| `npm run test:contract -- --target=mock` / `--target=real` | mock and backend match this feature's contract |
| `npm test -w backend -- monitoring search` | filter matrix (SC-005), keyset paging stable while inserting, `304` when unchanged |
| `npm test -w backend -- deletion` | each scope removes rows, review items, idempotency records; outbox empties; files gone; audit entry has no plate (SC-006) |
| `npm test -w backend -- photos` | expired/forged signature → 403; deleted photo → 404; guard token never receives links |
| `npm run perf:search -w backend` | first page ≤ 2 s p95 on a 12-month dataset (SC-004) |
| `npm run e2e -w apps/supervisor` | dashboard, search, history, deletion with confirmation, review list |

## Manual validation

1. **Count (§9-5, SC-001)**: dashboard count = open visits; register an entry on a guard phone →
   count changes within 2 s (SC-002) while the Responsable does nothing; after 15 min idle the
   Responsable is still logged out (refresh is not activity, 001 R-3).
2. **Find a vehicle (§9-5, SC-003)**: search by date + partial plate → found in < 30 s.
3. **Filters**: each filter alone and combined; « présent depuis plus de 24 h » lists the 30 h
   vehicle.
4. **History**: vehicle record shows every visit with entry/exit thumbnails; full photo opens.
5. **Deletion**: delete a photo (« photo supprimée » shown), a visit, then a whole history; each asks
   for confirmation; files disappear from the volume; `audit_log` entries contain no plate.
6. **À vérifier**: flagged items from 002 appear; resolving one with a note removes it from the
   open list.
7. **Guard**: with a guard token, every route above returns 403 (SC-006).
