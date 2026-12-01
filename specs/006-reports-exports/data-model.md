# Data Model: 006 Exports of Search Results

## export_jobs

| Field | Type | Rules |
|---|---|---|
| id | uuid PK | also the file name |
| format | enum `csv` \| `pdf` | NOT NULL |
| filters | jsonb | 003 `VisitSearch` without `cursor`/`limit` (contains the plate fragment; deleted with the job) |
| status | enum | `queued`, `running`, `done`, `failed`, `cancelled` |
| total_rows | integer | set when the query runs |
| done_rows | integer | progress |
| bytes | bigint | NULL until done |
| error | text | NULL |
| requested_by | text | `supervisor` |
| created_at, started_at, finished_at | timestamptz | |
| expires_at | timestamptz | finished_at + 1 h; file and row purged after it |

CHECK: at most 3 jobs in `queued`/`running` (enforced in the insert transaction with a lock, like
004 D-1).

```text
 queued ──worker claims──► running ──► done ──1 h or DELETE──► (row + file purged)
    │                         └──error──► failed ──1 h──► purged
    └──DELETE──► cancelled (worker stops at the next 1 000 rows)
```

Files stored with the `PhotoStore` mechanism under a separate `exports/` prefix, never with photos.

## Audit (no plate values)

`export.requested`, `export.completed`, `export.failed`, `export.downloaded`, `export.deleted`.
