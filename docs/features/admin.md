# Admin area

Users with a verified email at `ADMIN_EMAIL_DOMAIN`
(`chealt.com`, in `wrangler.toml`) are admins (`packages/admin/src/admin.js`).
The Worker runs first for `/{lang}/admin*` and serves those pages only to
admins (404 for everyone else, never cached), and the admin API
(`/api/admin/*`, the guard's `admin` policy) answers only them (403
otherwise). The account menu links admins to `/{lang}/admin/`.
The admin navigation's **Sign out** signs out as the account menu does
(`POST /api/auth/sign-out`) and goes to the map, `/{lang}/`.

## Overview and dashboard

The overview, `/{lang}/admin/`, starts with a dashboard: bar charts of the
errors, page views and sign-ins per day for the last 30 days, each with its
total and a link to the page with more (errors, usage), and the 10 most
visited pages of those days (the `page_path` counts), each with a bar as long
as its share of the first. One request,
`GET /api/admin/dashboard` (`packages/admin/src/admin-dashboard.js`), counts
them from the admin database. The sections are only in the navigation at
the top of every admin page.

The charts are `components/bar-chart`, shared with the usage page: the Astro
component renders the chart's frame, and `renderBarChart` fills in a bar per
day.

## Chargers

**Chargers** (Community, #534) is the place for a charger's data, all
rendered on the server (`packages/worker/src/charger-admin.js`). Its search,
`/{lang}/admin/chargers/` (`?q=`, `GET /api/admin/chargers`), finds chargers
by ID, name, operator or address, and has the map's filters: charging power,
connectors, places nearby and operator (`&power=`, `&connector=`,
`&nearby=`, `&operator=`). A charger's page,
`/{lang}/admin/chargers/charger/?id=` (`GET /api/admin/chargers/charger`),
shows it as the map does, and has a tab each (`&tab=`) for its prices,
reported changes, unavailability flags and price alerts. Its other sub-pages
list all chargers' reported changes (`chargers/reports/`), unavailability
flags (`chargers/unavailability/`), prices (`chargers/prices/` and
`chargers/changes/`, see [Price history](price-history.md#admin)) and price
alerts (`chargers/alerts/`). Each charger in them links to its page.

The admin pages name a charger as the map does: a charger with duplicates in
other sources is merged with them by `mergeDuplicates`
(`packages/worker/src/duplicates.js`, through `merged-chargers.js`), so an
EIPA charger without a name gets its OpenStreetMap duplicate's, and either
ID opens the same page. The old pages (`admin/prices/`,
`admin/charger-reports/`, `admin/unavailability/`, `admin/suggestions/`)
redirect to the new ones.

## Suggested chargers

Signed-in users can open **Suggest a charger** from the account menu
(`<ev-suggest-charger-dialog>`) and submit a new charger location with a
proof photo and one or more chargers (connector type, power in kW and
quantity) to `POST /api/charger-suggestions`
(`packages/worker/src/charger-suggestions.js`). They can also open
**My suggested chargers** from the account menu (`/{lang}/suggestions/`,
`<ev-user-suggestions>`) to view their own submitted suggestions and filter
them by status (`pending`, `approved`, `rejected`).

Suggestions and their uploaded proof photos
(`GET /api/charger-suggestions/{id}/photo`, served with
`Cache-Control: private, no-store`) are scoped strictly to the submitting
user and admins — no other user or public charger tile can access the
uploaded picture. Admins review suggestions under **Chargers**, at
`/{lang}/admin/chargers/suggestions/` (`<ev-admin-suggestions>`,
`GET /api/admin/charger-suggestions`, filterable by `pending`, `approved`,
`rejected` or all) and approve or reject them;
approving a suggestion upserts the charger details (without the proof photo)
into `chargers` and `chargers_rtree` with source `community`.

The proof photos are stored in D1, so each account may keep 5 suggestions, 5
reported changes and 20 unavailability flags waiting for review; a reviewed
one (and its photos) is deleted 30 days after its review, so no account can
grow the database without bound.
