# Performance

Measured the OpenTelemetry way, and kept 14 days in the admin database
(`spans` and `web_vitals`, `admin-migrations/0003_performance.sql`), with no
user IDs and no IP addresses.

## Traces

A trace follows one API call through every layer, each with its span:

1. **The page** (`src/lib/performance.js`) wraps `fetch`: every call to the
   API (not the telemetry, usage and errors calls) is a client
   span, and gets a W3C `traceparent` header with its trace and span IDs. A
   page samples its traces (20%); only sampled pages send their spans.
2. **The Worker** (`src/tracing.js`) continues that trace with a server span
   for the request, named after the route that handled it (or starts a trace,
   sampled at `TRACE_SAMPLE_RATE`, default 0.2). Routes marked `untraced`
   (telemetry, usage, errors) aren't recorded.
3. **D1**: the app database's binding is wrapped, so every query and batch
   is a child span of the request, with its statement (`?` placeholders, no
   values). The current trace is found with `AsyncLocalStorage`, so the
   wrapped binding works for anything holding it, e.g. Better Auth.

The Worker writes a trace when it's sampled, slower than a second, or
failed (5xx), after the response. Spans use OpenTelemetry's semantic
conventions: `http.request.method`, `http.route`, `url.path`,
`http.response.status_code`, `db.system`, `db.namespace`,
`db.operation.name`, `db.query.text`, `db.operation.batch.size`.

## Web Vitals

Pages (not the admin area) report LCP, INP, CLS, FCP and TTFB with
[web-vitals](https://github.com/GoogleChrome/web-vitals), with their rating
and the kind of page (home, country, legal).

## Over time

Below the Web Vitals, a bar chart shows one vital's P75 per day for the last
14 days, whatever the period, with a button per vital (LCP first). The
summary carries it as `vitalsByDay` (`packages/admin/src/performance-stats.js`),
computed with the same window functions as the P75s, per vital and day. A day
without measurements says so instead of showing 0, as CLS can really be 0.

## Only real users

The numbers are meant to be real users': only production's own addresses
(`PRODUCTION_HOSTS` in `wrangler.toml`, `src/real-traffic.js`) record
traces and the pages' telemetry. The pull requests' previews share the
databases but record nothing (their telemetry is accepted and dropped),
and the Worker's own tooling routes, CI's test reports and the UI evidence
GitHub fetches for pull request comments, are `untraced`. Locally, without
the setting, everything records.

## Sending

Spans and Web Vitals go batched to `POST /api/telemetry`
(`src/telemetry.js`). With a service worker, the page hands each one to it
(`src/lib/report-channel.js`), together with its usage counts and errors:
the service worker merges every tab's into one outbox in IndexedDB, sends
it 10 seconds after the first report of a batch, and keeps what it couldn't
send for Background Sync, so closing or freezing a tab loses nothing and no
page keeps a timer. Without one (the first visit until it takes over, or
when it's blocked), the page sends them itself every 30 seconds and when
it's left. The Worker keeps only valid spans and vitals, and only known
attributes, and deletes what's older than 14 days every 15 minutes. The
public endpoint stores at most 50,000 spans and 10,000 vitals a day
(`MAX_SPANS_PER_DAY` and `MAX_VITALS_PER_DAY`), and the Worker's own
traces count toward the same 50,000 spans, so neither can fill the admin
database; past the cap, a trace is skipped and a batch is accepted but
not recorded.

## The admin page

Admins see it at `/{lang}/admin/performance/` (`<ev-admin-performance>`,
`src/performance-stats.js`), for the last 24 hours, 7 or 14 days:

- **Core Web Vitals**: each one's P75, rated against Google's thresholds
  (good, needs improvement, poor).
- **Requests, in the Worker**: per route, how many, P75, P95, the slowest
  and the failed ones; and the same for **API calls as the page saw them**.
- **Slowest database queries**, by statement.
- **Slowest requests**: each opens its trace as a waterfall, every span
  placed by its start and length and indented by its depth, from the page
  through the Worker to D1.

The percentiles are computed in SQL with window functions:
`GET /api/admin/performance?days=` and
`GET /api/admin/performance/traces/{traceId}`.
