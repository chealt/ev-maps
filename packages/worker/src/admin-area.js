// EV Maps' configuration of the generic admin package (@ev-maps/admin): the
// site's locales, the events its pages count, the server-rendered admin
// pages, and the extra stats of the usage API (the most favorited chargers).
// Everything here is EV Maps; the package itself knows none of it.

import { createAdminArea, errorFilters } from "@ev-maps/admin/admin.js";
import { dashboard } from "@ev-maps/admin/admin-dashboard.js";
import { preferenceStats } from "./preference-stats.js";
import { sponsorStats } from "./sponsor-stats.js";
import { performancePage } from "@ev-maps/admin/performance-stats.js";
import { createTestReports } from "@ev-maps/admin/test-reports.js";
import { createUsage } from "@ev-maps/admin/usage.js";
import { listAdminPrices, queryParam } from "./charger-prices.js";
import {
  adminCharger,
  idParam,
  searchChargers,
  searchFilters,
  searchParam,
} from "./charger-admin.js";
import { priceSpread, spreadFilters } from "./price-spread.js";
import { listAdminPriceAlerts } from "./price-alerts.js";
import { listAdminFlags } from "./charger-unavailability.js";
import { listAdminReports } from "./charger-reports.js";
import { listAdminSuggestions } from "./charger-suggestions.js";

const LOCALES = ["en", "pl", "hu", "es", "de", "fr", "sk", "cs", "nb", "sv", "pt", "it", "da"];

// The events the pages may send, and how their dimension looks. The pages'
// counts go to POST /api/usage, which anyone can call, and usage_daily keeps
// a row per day, event and dimension for 400 days: each pattern must bound
// the values, not just their shape, or anyone could add rows without bound by
// sending a new one (an error report's map had the same problem, #579).
const PAGE_EVENTS = {
  page_view: /^(en|pl|hu|es|de|fr|sk|cs|nb|sv|pt|it|da):(home|country|legal)$/,
  // Which page: the site's own (not the admin area), e.g. /hu/hu/.
  page_path: /^\/(en|pl|hu|es|de|fr|sk|cs|nb|sv|pt|it|da)\/([a-z]{2}\/|privacy\/|terms\/)?$/,
  // The charger's source, as the map tracks it (packages/app's GoogleMap.js:
  // charger.source); the sources are src/import's and the community's.
  charger_opened: /^(ocm|osm|eipa|irve|community)$/,
  // The kind of filter the map turned on (GoogleMap.js's *-filter buttons,
  // and the operator checkboxes), or "other".
  filter_used: /^(power|connector|operator|price|availability|favorites|nearby|other)$/,
  locate_me: /^$/,
  list_opened: /^$/,
  // How the sign-in started (UserMenu.js): a provider or a method.
  sign_in_started: /^(google|github|microsoft|apple|passkey|email)$/,
  // The device's own settings on a page view, e.g. "theme:dark" (#373).
  preference: /^(theme:(system|light|dark)|animations:(on|off|reduced))$/,
};

// The admin review pages' ?status= as the admin API takes it: pending when
// there's none, every status (none) for "all".
const reviewStatusUrl = (url) => {
  const status = url.searchParams.get("status") ?? "pending";
  const apiUrl = new URL(url);
  apiUrl.search = status === "all" ? "" : `?status=${encodeURIComponent(status)}`;
  return apiUrl;
};

// The reports page's ?branch= as the reports API takes it: main when there's
// none, every branch (none) for "all".
const reportsUrl = (url) => {
  const branch = url.searchParams.get("branch") || "main";
  const apiUrl = new URL(url);
  if (branch === "all") {
    apiUrl.searchParams.delete("branch");
  } else {
    apiUrl.searchParams.set("branch", branch);
  }
  return apiUrl;
};

const usage = createUsage({ events: PAGE_EVENTS });

// The chargers most users have as a favorite now (the main database's
// favorites), most first, as the usage API's top items: [{ id, name, count }].
// The name is from the copy the favorites keep.
const MOST_FAVORITED = 10;
const mostFavorited = async (db, limit = MOST_FAVORITED) => {
  const { results } = await db
    .prepare(
      `SELECT charger_id, COUNT(*) AS users, MAX(charger) AS charger FROM favorites
       GROUP BY charger_id ORDER BY users DESC, charger_id LIMIT ?`
    )
    .bind(limit)
    .all();
  return results.map(({ charger_id: id, users, charger }) => {
    let name = null;
    try {
      const saved = JSON.parse(charger);
      name = saved.name || saved.operator || saved.address || null;
    } catch {
      // A copy that doesn't parse: the ID is enough to find it.
    }
    return { id, name, count: users };
  });
};

const pageOf = (url) => Math.max(1, Number.parseInt(url.searchParams.get("page"), 10) || 1);

const admin = createAdminArea({
  locales: LOCALES,
  usageExtraStats: async (env) => ({ top: env.DB ? await mostFavorited(env.DB) : [] }),
  serverPages: [
    {
      // The Chargers admin (#534): the search, ?q=, rendered on the server.
      path: "chargers",
      data: (env, url) => searchChargers(env.DB, searchParam(url), searchFilters(url)),
    },
    {
      // A charger, ?id=: the merged charger and its prices, reports,
      // unavailability flags and price alerts, rendered on the server.
      path: "chargers/charger",
      data: (env, url) => adminCharger(env.DB, idParam(url)),
    },
    {
      // The chargers reported unavailable (#371), rendered on the server.
      path: "chargers/unavailability",
      data: (env) => listAdminFlags(env.DB),
    },
    {
      // The spread of the filtered chargers' prices, as a chart (#518),
      // rendered on the server.
      path: "chargers/prices",
      data: (env, url) => priceSpread(env.DB, spreadFilters(url)),
    },
    {
      // The price changes (#463), of ?q='s chargers (#526), rendered on the
      // server.
      path: "chargers/changes",
      data: (env, url) => listAdminPrices(env.DB, queryParam(url)),
    },
    {
      // The cheap price alerts (#501), rendered on the server.
      path: "chargers/alerts",
      data: (env) => listAdminPriceAlerts(env.DB),
    },
    {
      // The charger reports, rendered on the server: ?status= pending (the
      // default), approved, rejected or all.
      path: "chargers/reports",
      data: (env, url) => listAdminReports(env.DB, reviewStatusUrl(url)),
    },
    {
      // The overview, with its dashboard, rendered on the server.
      path: new RegExp(`^/(${LOCALES.join("|")})/admin/$`),
      data: (env) => dashboard(env.ADMIN_DB),
    },
    {
      // The charger suggestions, rendered on the server, with ?status= too.
      path: "chargers/suggestions",
      data: (env, url) => listAdminSuggestions(env.DB, reviewStatusUrl(url)),
    },
    {
      // The usage stats of ?days=, rendered on the server.
      path: "usage",
      data: (env, url) => admin.usage(env, url),
    },
    {
      // The support links' clicks and the new sponsors of ?days= (#435),
      // rendered on the server.
      path: "sponsors",
      data: (env, url) => sponsorStats(env.DB, url),
    },
    {
      // A page of CI's test reports, of ?branch= (main by default, "all"
      // for every branch), rendered on the server.
      path: "reports",
      data: (env, url) => testReports.reports(env, reportsUrl(url)),
    },
    {
      // What users prefer, a page per section (#373), rendered on the
      // server.
      path: "usage/(settings|filters|routes)",
      data: (env) => preferenceStats(env),
    },
    {
      // The summary of ?days=, or a trace's spans (?trace=), rendered on
      // the server.
      path: "performance",
      data: (env, url) => performancePage(env.ADMIN_DB, url),
    },
    {
      // The errors page is rendered on the server, per request.
      path: "errors",
      data: (env, url) => {
        const error = url.searchParams.get("error");
        return /^[0-9a-f]{8}$/.test(error ?? "")
          ? admin.errorOccurrences(env.ADMIN_DB, error, pageOf(url))
          : admin.errorGroups(env.ADMIN_DB, pageOf(url), errorFilters(url));
      },
    },
  ],
});

const testReports = createTestReports({ locales: LOCALES, isAdmin: admin.isAdmin });

// The charger pages' old URLs, before the Chargers admin (#534): their new
// path under /{lang}/admin/, and how the query carries over.
const MOVED_PAGES = {
  "prices/": { to: "chargers/prices/" },
  "prices/changes/": { to: "chargers/changes/" },
  "prices/alerts/": { to: "chargers/alerts/" },
  "prices/charger/": { to: "chargers/charger/", rename: { charger: "id" } },
  "charger-reports/": { to: "chargers/reports/" },
  "unavailability/": { to: "chargers/unavailability/" },
  "suggestions/": { to: "chargers/suggestions/" },
};
const movedPagePath = new RegExp(
  `^/(${LOCALES.join("|")})/admin/(${Object.keys(MOVED_PAGES).join("|")})$`
);

// The moved page's new URL, with the query (its renamed parameters too).
const movedPageUrl = (url) => {
  const [, lang, path] = url.pathname.match(movedPagePath);
  const { to, rename = {} } = MOVED_PAGES[path];
  const target = new URL(`/${lang}/admin/${to}`, url);
  for (const [key, value] of url.searchParams) {
    target.searchParams.append(rename[key] ?? key, value);
  }
  return target;
};

// Admins go to the moved page; everyone else gets the admin area's 404.
const movedPageRoutes = [
  {
    name: "moved admin page",
    matches: (request, url) => movedPagePath.test(url.pathname),
    handle: async ({ request, env, url, signedInUser }) => {
      const user = await signedInUser();
      if (!admin.isAdmin(env, user)) {
        return admin.adminPageResponse(request, env, user);
      }
      return new Response(null, {
        status: 301,
        headers: { location: movedPageUrl(url).toString(), "cache-control": "private, no-store" },
      });
    },
  },
];

const adminApiResponse = admin.adminApiResponse;
const adminPageResponse = admin.adminPageResponse;
const adminRoutes = admin.routes;
const adminPageRoutes = [...movedPageRoutes, ...admin.pageRoutes];
const countEvent = usage.countEvent;
const isAdmin = admin.isAdmin;
const isAdminPage = admin.isAdminPage;
const testReportsJobs = testReports.jobs;
const testReportsPageRoutes = testReports.pageRoutes;
const testReportsRoutes = testReports.routes;
const usageJobs = usage.jobs;
const usageRoutes = usage.routes;

export {
  adminApiResponse,
  adminPageResponse,
  adminRoutes,
  adminPageRoutes,
  countEvent,
  isAdmin,
  isAdminPage,
  mostFavorited,
  movedPageUrl,
  testReportsJobs,
  testReportsPageRoutes,
  testReportsRoutes,
  usage,
  usageJobs,
  usageRoutes,
};
