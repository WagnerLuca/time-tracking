# Response times and usage

Two pages, both built from counts only.

| Page | Who | What |
| --- | --- | --- |
| **Antwortzeiten** (`/operations`, user menu / "Mehr") | the server's operators | requests, errors, p50/p95 and SQL commands: whole server and per endpoint, 24 hours by hour or 7/30/90 days by day |
| **Nutzung** (`/organizations/{slug}/usage`, tab) | the owner of that organization | active members and time entries per day, how times were recorded, exports, requests, terminal scans, push |

## Configuration

| Setting | Compose variable | Meaning |
| --- | --- | --- |
| `Operations:OperatorEmails` | `OPERATOR_EMAILS` | e-mail addresses of the operators' accounts, separated by commas. Empty = nobody. The account's address must be confirmed (registering a listed address is not enough). Checked on every request; a change needs a backend restart. |
| `Operations:Enabled` | `OPERATIONS_ENABLED` | `false` = nothing is measured or stored |

In Development the demo owner (`max.mueller@example.com`) is an operator.

## How it works

- `RequestMetricsMiddleware` measures every `/api` request (outside the exception handler, so with the final status) and
  adds it to `OperationsRecorder` in memory. No request waits for a database write.
- `OperationsFlushService` writes once a minute and at shutdown. A failed write is kept and tried again; a crash loses at
  most the last minute. Several backend instances on one database are safe (advisory lock).
- `RequestMetrics` holds one row per UTC hour, method and **route template** (`organizations/{slug}/members/{id}`), with a
  histogram of 14 duration classes (`DurationHistogram`). Percentiles are therefore accurate to the width of a class.
  Calls that hit no endpoint are one row, `(unknown)`.
- SQL commands are those EF sends (`SqlCommandCounter`); the row-level security stamp per connection is not counted. The
  in-memory database sends none, so the column is hidden there.
- `UsageDays` holds one row per organization and org-local day. It is opened during the day and completed after it ends;
  a day without a row was not recorded.
- Entries by source, terminal scans and requests are read from the existing tables.

## Privacy

- Response times contain no user, no organization, no address, no path values.
- To count each member once per day, `UsageMarks` notes "member X used organization Y today". Its row-level security lets
  no request read it, not even an owner's, and it is deleted within 15 minutes after the day ends (organization's local
  time). Only the number stays.
- "Active" means at least one successful request to that organization by one of its members. Terminal scans do not count.
- Organizations with fewer than **5** members get no figures. Days with fewer than 5 active members (or people with
  entries) are hidden, and hidden days are also left out of the entry totals, which would otherwise give them away. Exports,
  requests and terminal scans are shown only as totals of the period, without that threshold per day.
- These rules make the figures unsuitable for judging one person, but whether a works council has to agree to the page is
  a question for the organization.
- Kept: response times 100 days, usage days 400 days (`RefreshTokenCleanupService`).
