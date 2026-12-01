// The spread of chargers' prices for the admin price chart (#518): the
// chargers with a price history that pass the filters (country, charging
// power, connector, operator, or the IDs asked for), their hourly prices of
// the period, as dots by the hour of the day or of the week (in the
// source's time zone). Each dot is a price at an hour with how many
// charger-hours had it, so a year of thousands of chargers stays small.
// One chart per unit: Polish and French prices aren't comparable.
//
// The admin page /{lang}/admin/chargers/prices/ is rendered on the server with it
// (src/admin-area.js); GET /api/admin/prices/spread gives the same.

import { PRICE_SOURCES, hourOf, hourlyPrices } from "./charger-prices.js";
import { connectorType } from "./charger-values.js";

const SPREAD_PATH = "/api/admin/prices/spread";
const HOUR_MS = 60 * 60 * 1000;
const PERIODS = [1, 7, 30, 90, 365];
const DEFAULT_DAYS = 30;
const AXES = ["hour", "week"];
const MAX_IDS = 50;

// As the map's charging power filter (packages/app GoogleMap.astro).
const POWER_RANGES = {
  "under-50": { minKw: 0, maxKw: 50 },
  "50-150": { minKw: 50, maxKw: 150 },
  "150-300": { minKw: 150, maxKw: 300 },
  "300-plus": { minKw: 300 },
};

// As the map's connector groups (packages/app src/lib/connector-groups.js).
const CONNECTOR_GROUPS = {
  ccs: ["ccs2", "ccs1"],
  chademo: ["chademo"],
  type2: ["type2", "type2-socket", "type2-tethered"],
  type1: ["type1"],
  tesla: ["nacs", "tesla-supercharger", "tesla-destination", "tesla-model-sx"],
  household: ["schuko", "cee-7-5", "europlug"],
};

// The filters of the page's query, each null when not set (or not valid).
const spreadFilters = (url) => {
  const params = url.searchParams;
  const pick = (name, values) => (values.includes(params.get(name)) ? params.get(name) : null);
  const country = params.get("country")?.trim().toUpperCase();
  const operator = params.get("operator")?.trim();
  const ids = (params.get("ids") ?? "")
    .split(/[\s,]+/)
    .filter((id) => /^[^:]+:.+$/.test(id) && id.length <= 200)
    .slice(0, MAX_IDS);
  return {
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    power: pick("power", Object.keys(POWER_RANGES)),
    connector: pick("connector", Object.keys(CONNECTOR_GROUPS)),
    operator: operator ? operator.slice(0, 100) : null,
    ids: ids.length ? ids : null,
    days: Number(pick("days", PERIODS.map(String)) ?? DEFAULT_DAYS),
    axis: pick("axis", AXES) ?? "hour",
  };
};

const connectorTypes = (connectors) => {
  try {
    return JSON.parse(connectors ?? "[]").map(({ type }) => connectorType(type));
  } catch {
    return [];
  }
};

const passes = (charger, filters) => {
  if (filters.ids && !filters.ids.includes(charger.id)) {
    return false;
  }
  if (filters.country && charger.country !== filters.country) {
    return false;
  }
  if (filters.power) {
    const { minKw, maxKw = Infinity } = POWER_RANGES[filters.power];
    const power = charger.powerKw;
    if (power === null || power < minKw || power >= maxKw) {
      return false;
    }
  }
  if (filters.connector) {
    const types = CONNECTOR_GROUPS[filters.connector];
    if (!charger.types.some((type) => types.includes(type))) {
      return false;
    }
  }
  return !(
    filters.operator &&
    !`${charger.operator ?? ""} ${charger.name ?? ""}`
      .toLowerCase()
      .includes(filters.operator.toLowerCase())
  );
};

// The local hour of the day (0-23) and of the week (0 is Monday 00:00).
const localHours = (timeZone) => {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "numeric",
    weekday: "short",
  });
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const cache = new Map();
  return (time) => {
    if (!cache.has(time)) {
      const parts = Object.fromEntries(
        format.formatToParts(new Date(time)).map(({ type, value }) => [type, value])
      );
      const hour = Number(parts.hour) % 24;
      cache.set(time, { hour, week: days.indexOf(parts.weekday) * 24 + hour });
    }
    return cache.get(time);
  };
};

const round = (value) => Math.round(value * 100) / 100;

// The chargers with a history and what the filters look at.
const pricedChargers = async (db) => {
  const { results } = await db
    .prepare(
      `SELECT l.charger_id, l.source, c.country, c.name, c.operator, c.max_power_kw,
         c.connectors
       FROM charger_price_latest l
       LEFT JOIN chargers c
         ON c.source = l.source
         AND c.source_id = substr(l.charger_id, instr(l.charger_id, ':') + 1)`
    )
    .all();
  return results.map((row) => ({
    id: row.charger_id,
    source: row.source,
    country: row.country,
    name: row.name,
    operator: row.operator,
    powerKw: row.max_power_kw,
    types: connectorTypes(row.connectors),
  }));
};

// The chargers' changes of the period, and each one's last before it.
const changesOf = async (db, from, to) => {
  const [{ results: changes }, { results: before }] = await Promise.all([
    db
      .prepare(
        `SELECT charger_id, recorded_at, price FROM charger_prices
         WHERE recorded_at >= ? AND recorded_at <= ? ORDER BY charger_id, recorded_at`
      )
      .bind(from, to)
      .all(),
    db
      .prepare(
        `SELECT charger_id, MAX(recorded_at) AS recorded_at, price FROM charger_prices
         WHERE recorded_at < ? GROUP BY charger_id`
      )
      .bind(from)
      .all(),
  ]);
  const byCharger = new Map();
  for (const change of changes) {
    if (!byCharger.has(change.charger_id)) {
      byCharger.set(change.charger_id, []);
    }
    byCharger.get(change.charger_id).push(change);
  }
  return { byCharger, before: new Map(before.map((row) => [row.charger_id, row])) };
};

// The chart's data: the filters, the options (the countries with prices),
// and a chart per unit: { unit, timeZone, chargers, hours, min, max,
// points: [{ x, price, count }] }.
const priceSpread = async (db, filters, now = Date.now()) => {
  const [chargers, { results: runs }] = await Promise.all([
    pricedChargers(db),
    db.prepare("SELECT source, recorded_at FROM charger_price_runs").all(),
  ]);
  const countries = [...new Set(chargers.map(({ country }) => country).filter(Boolean))].sort();
  const lastRun = new Map(runs.map((row) => [row.source, row.recorded_at]));
  const matching = chargers.filter(
    (charger) => lastRun.has(charger.source) && passes(charger, filters)
  );
  const end = hourOf(now);
  const from = end - (filters.days * 24 - 1) * HOUR_MS;
  const { byCharger, before } = matching.length
    ? await changesOf(db, from, end)
    : { byCharger: new Map(), before: new Map() };
  const charts = new Map();
  for (const charger of matching) {
    const changes = byCharger.get(charger.id) ?? [];
    const previous = before.get(charger.id) ?? null;
    if (!changes.length && !previous) {
      continue;
    }
    const { unit, timeZone } = PRICE_SOURCES[charger.source];
    if (!charts.has(unit)) {
      charts.set(unit, {
        unit,
        timeZone,
        local: localHours(timeZone),
        chargers: 0,
        hours: 0,
        dots: new Map(),
      });
    }
    const chart = charts.get(unit);
    const to = Math.min(lastRun.get(charger.source), end);
    // Before its first change, nothing is known.
    const start = previous ? from : Math.max(from, changes[0].recorded_at);
    if (start > to) {
      continue;
    }
    const hours = hourlyPrices(changes, previous, start, to);
    let priced = 0;
    hours.forEach((price, index) => {
      if (price === null) {
        return;
      }
      priced++;
      const x = chart.local(start + index * HOUR_MS)[filters.axis];
      const key = `${x}|${round(price)}`;
      chart.dots.set(key, (chart.dots.get(key) ?? 0) + 1);
    });
    if (priced) {
      chart.chargers++;
      chart.hours += priced;
    }
  }
  return {
    filters,
    countries,
    from,
    to: end,
    matching: matching.length,
    charts: [...charts.values()]
      .filter(({ chargers: count }) => count > 0)
      .map(({ unit, timeZone, chargers: count, hours, dots }) => {
        const points = [...dots].map(([key, dotCount]) => {
          const [x, price] = key.split("|").map(Number);
          return { x, price, count: dotCount };
        });
        const prices = points.map(({ price }) => price);
        return {
          unit,
          timeZone,
          chargers: count,
          hours,
          min: Math.min(...prices),
          max: Math.max(...prices),
          points: points.sort((a, b) => a.x - b.x || a.price - b.price),
        };
      }),
  };
};

const routes = [
  {
    name: "admin-price-spread",
    limiter: "ADMIN_LIMITER",
    signedIn: true,
    admin: true,
    matches: (request, url) => request.method === "GET" && url.pathname === SPREAD_PATH,
    handle: async ({ env, url }) =>
      new Response(JSON.stringify(await priceSpread(env.DB, spreadFilters(url))), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
        },
      }),
  },
];

export { CONNECTOR_GROUPS, POWER_RANGES, connectorTypes, priceSpread, routes, spreadFilters };
