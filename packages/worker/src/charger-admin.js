// The Chargers admin (#534): find a charger, open it, and see its price
// history, reports, unavailability flags and price alerts in one place. A
// charger is the merged one the map shows (src/merged-chargers.js), with the
// rows of each of its sources' IDs.
//
// - GET /api/admin/chargers?q=Reduta: the chargers whose ID is q, or whose
//   name, operator or address has it, merged, a duplicate pair once; and
//   the filters (#534, #544): &country= (an ISO 3166-1 alpha-2 code),
//   &power= (a charging power range), &connector= (a connector group),
//   &nearby= (a kind of place next to it) and &operator= (in its operator
//   or name), a page of them at a time, &page= (#582)
// - GET /api/admin/chargers/charger?id=eipa:1: a charger and its data
//
// The admin pages /{lang}/admin/chargers/ and /{lang}/admin/chargers/charger/
// are rendered on the server with the same data (src/admin-area.js).

import { PRICE_SOURCES, adminChargerPrices } from "./charger-prices.js";
import { listAdminReports } from "./charger-reports.js";
import { listAdminFlags } from "./charger-unavailability.js";
import { displayName, mergedChargers } from "./merged-chargers.js";
import { AMENITIES } from "./amenities.js";
import { listAdminPriceAlerts } from "./price-alerts.js";
import { CONNECTOR_GROUPS, POWER_RANGES, connectorTypes } from "./price-spread.js";

const ADMIN_CHARGERS_PATH = "/api/admin/chargers";
const ADMIN_CHARGER_PATH = "/api/admin/chargers/charger";
// The chargers on a page of the search.
const PAGE_SIZE = 50;
const MAX_QUERY = 200;
// The rows a search with the connector filter looks through for its
// matches: the filter is applied to them, as the connectors are JSON.
const MAX_CANDIDATES = 1000;

const json = (data) =>
  new Response(JSON.stringify(data), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });

const CHARGER_ID = /^[a-z]+:.+$/;

// A LIKE pattern of `text` anywhere, its wildcards taken as they are.
const containsPattern = (text) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// What the admin pages show of a merged charger.
const summaryOf = (charger) => ({
  id: charger.id,
  ids: charger.ids,
  sources: charger.sources,
  name: displayName(charger),
  operator: charger.operator ?? null,
  address: charger.address || null,
  location: charger.location,
  status: charger.status ?? null,
  maxPowerKw: charger.maxPowerKw ?? null,
  numberOfPoints: charger.numberOfPoints ?? null,
  // What else the source says, so a charger without a name (many of
  // OpenStreetMap's, #584) still has details on its page.
  access: charger.access ?? null,
  usageCost: charger.usageCost ?? null,
  free: charger.free ?? false,
  connectors: charger.connectors ?? [],
});

// The search's filters, as the map's (packages/app GoogleMap.astro), each
// null when not set (or not valid).
const searchFilters = (url) => {
  const params = url.searchParams;
  const pick = (name, values) => (values.includes(params.get(name)) ? params.get(name) : null);
  const country = params.get("country")?.trim().toUpperCase();
  const operator = params.get("operator")?.trim();
  return {
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    power: pick("power", Object.keys(POWER_RANGES)),
    connector: pick("connector", Object.keys(CONNECTOR_GROUPS)),
    nearby: pick(
      "nearby",
      AMENITIES.map(({ id }) => id)
    ),
    operator: operator ? operator.slice(0, 100) : null,
  };
};

const NO_FILTERS = { country: null, power: null, connector: null, nearby: null, operator: null };

// The SQL conditions of the query and the filters but the connector's.
const conditionsOf = (query, filters) => {
  const conditions = [];
  const params = [];
  if (query) {
    const pattern = containsPattern(query);
    conditions.push(`((source || ':' || source_id) = ?
      OR name LIKE ? ESCAPE '\\' OR operator LIKE ? ESCAPE '\\' OR address LIKE ? ESCAPE '\\')`);
    params.push(query, pattern, pattern, pattern);
  }
  if (filters.country) {
    conditions.push("country = ?");
    params.push(filters.country);
  }
  if (filters.power) {
    const { minKw, maxKw } = POWER_RANGES[filters.power];
    conditions.push(
      maxKw === undefined ? "max_power_kw >= ?" : "max_power_kw >= ? AND max_power_kw < ?"
    );
    params.push(...(maxKw === undefined ? [minKw] : [minKw, maxKw]));
  }
  if (filters.nearby) {
    const { bit } = AMENITIES.find(({ id }) => id === filters.nearby);
    conditions.push("(amenities & ?) != 0");
    params.push(bit);
  }
  if (filters.operator) {
    const pattern = containsPattern(filters.operator);
    conditions.push("(operator LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }
  return { where: conditions.join(" AND ") || "TRUE", params };
};

const countriesOf = async (db) => {
  const { results } = await db
    .prepare("SELECT DISTINCT country FROM chargers WHERE country IS NOT NULL ORDER BY country")
    .all();
  return results.map(({ country }) => country);
};

// The chargers matching `query` and the filters, merged: each merged charger
// once on a page, under its best record's ID, a page of PAGE_SIZE rows at a
// time (#582). The total counts the rows, so a duplicate pair counts twice;
// a pair split by a page's end shows on both. Searching scans the chargers'
// names, an admin's search.
const searchChargers = async (db, query, filters = NO_FILTERS, page = 1, pageSize = PAGE_SIZE) => {
  const filtering = Object.values(filters).some(Boolean);
  if (!query && !filtering) {
    return {
      query: null,
      filters,
      countries: await countriesOf(db),
      chargers: [],
      total: 0,
      page: 1,
      pages: 0,
    };
  }
  const { where, params } = conditionsOf(query, filters);
  // Alphabetically by the name shown (name, else operator), case-insensitively,
  // with unnamed chargers last and an exact ID match first (#591).
  const display = "COALESCE(NULLIF(TRIM(name), ''), NULLIF(TRIM(operator), ''))";
  const order = `ORDER BY ((source || ':' || source_id) = ?) DESC, ${display} IS NULL, ${display} COLLATE NOCASE, source, source_id`;
  const idOf = (row) => `${row.source}:${row.source_id}`;
  let total;
  let pageIds;
  const countries = countriesOf(db);
  if (filters.connector) {
    const { results } = await db
      .prepare(`SELECT source, source_id, connectors FROM chargers WHERE ${where} ${order} LIMIT ?`)
      .bind(...params, query ?? "", MAX_CANDIDATES)
      .all();
    const types = CONNECTOR_GROUPS[filters.connector];
    const ids = results
      .filter((row) => connectorTypes(row.connectors).some((type) => types.includes(type)))
      .map(idOf);
    total = ids.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(page, pages);
    pageIds = ids.slice((page - 1) * pageSize, page * pageSize);
  } else {
    const count = await db
      .prepare(`SELECT COUNT(*) AS total FROM chargers WHERE ${where}`)
      .bind(...params)
      .first();
    total = count?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(page, pages);
    const { results } = await db
      .prepare(`SELECT source, source_id FROM chargers WHERE ${where} ${order} LIMIT ? OFFSET ?`)
      .bind(...params, query ?? "", pageSize, (page - 1) * pageSize)
      .all();
    pageIds = results.map(idOf);
  }
  const merged = await mergedChargers(db, pageIds);
  const seen = new Set();
  const chargers = [];
  for (const id of pageIds) {
    const charger = merged.get(id);
    if (charger && !seen.has(charger.id)) {
      seen.add(charger.id);
      chargers.push(summaryOf(charger));
    }
  }
  return {
    query,
    filters,
    countries: await countries,
    chargers,
    total,
    page,
    pages: Math.ceil(total / pageSize),
  };
};

// The price history of the first of the IDs with one (only some sources
// have prices), else the first's.
const pricesOf = async (db, ids, now) => {
  const priced = ids.filter((id) => PRICE_SOURCES[id.split(":")[0]]);
  for (const id of priced) {
    const prices = await adminChargerPrices(db, id, now);
    if (prices.charger) {
      return prices;
    }
  }
  return priced.length ? adminChargerPrices(db, priced[0], now) : null;
};

// A charger's admin page: the merged charger and the data of all its IDs.
// An ID without a row (a charger gone from its source) still shows its
// data.
const adminCharger = async (db, id, now = Date.now()) => {
  if (!id) {
    return { chargerId: null, charger: null };
  }
  const merged = (await mergedChargers(db, [id])).get(id);
  const ids = merged?.ids ?? [id];
  const allStatuses = new URL("https://admin.invalid/?status=all");
  const [prices, reports, unavailability, alerts] = await Promise.all([
    pricesOf(db, ids, now),
    listAdminReports(db, allStatuses, { chargerIds: ids }),
    listAdminFlags(db, { chargerIds: ids }),
    listAdminPriceAlerts(db, now, { chargerIds: ids }),
  ]);
  return {
    chargerId: id,
    charger: merged ? summaryOf(merged) : null,
    prices,
    reports,
    unavailability,
    alerts,
  };
};

// The search's ?q=.
const searchParam = (url) => url.searchParams.get("q")?.trim().slice(0, MAX_QUERY) || null;

// The search's ?page=: a page number, the first when not one.
const pageParam = (url) => {
  const page = Number.parseInt(url.searchParams.get("page") ?? "", 10);
  return Number.isInteger(page) && page > 0 ? page : 1;
};

// The charger page's ?id=: a charger ID.
const idParam = (url) => {
  const id = url.searchParams.get("id")?.trim();
  return id && CHARGER_ID.test(id) && id.length <= MAX_QUERY ? id : null;
};

const routes = [
  {
    name: "admin-chargers",
    limiter: "ADMIN_LIMITER",
    signedIn: true,
    admin: true,
    matches: (request, url) => request.method === "GET" && url.pathname === ADMIN_CHARGERS_PATH,
    handle: async ({ env, url }) =>
      json(await searchChargers(env.DB, searchParam(url), searchFilters(url), pageParam(url))),
  },
  {
    name: "admin-charger",
    limiter: "ADMIN_LIMITER",
    signedIn: true,
    admin: true,
    matches: (request, url) => request.method === "GET" && url.pathname === ADMIN_CHARGER_PATH,
    handle: async ({ env, url }) => json(await adminCharger(env.DB, idParam(url))),
  },
];

export { adminCharger, idParam, pageParam, routes, searchChargers, searchFilters, searchParam };
