// Exchange rates (#466), so the app shows prices in the user's currency
// (the account menu's currency, the app's src/lib/currency.js):
// - A daily job takes the latest rates from Open Exchange Rates (the
//   OPEN_EXCHANGE_RATES_APP_ID secret; skipped without it) into
//   `exchange_rates`, as many of each currency as one US dollar buys. It also
//   runs while none are stored, e.g. after the first deploy.
// - GET /api/exchange-rates gives them: { rates: { EUR: 0.92, … }, updatedAt },
//   rates null while none are stored.

import { EVERY_15_MINUTES } from "@ev-maps/admin/crons.js";

const EXCHANGE_RATES_PATH = "/api/exchange-rates";
const RATES_URL = "https://openexchangerates.org/api/latest.json";
// The UTC hour of the daily refresh, at its first */15 run.
const REFRESH_HOUR = 4;
const CURRENCY_CODE = /^[A-Z]{3}$/;

// Rates change daily: the browser keeps them an hour.
const json = (data) =>
  new Response(JSON.stringify(data), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, max-age=3600",
    },
  });

const readRates = async (db) => {
  const { results } = await db
    .prepare("SELECT currency_code, rate, updated_at FROM exchange_rates")
    .all();
  if (!results.length) {
    return { rates: null, updatedAt: null };
  }
  return {
    rates: Object.fromEntries(results.map((row) => [row.currency_code, row.rate])),
    updatedAt: Math.max(...results.map((row) => row.updated_at)),
  };
};

// Stores { EUR: 0.92, … }, skipping anything that isn't a currency's rate;
// returns how many were stored.
const storeRates = async (db, rates, now) => {
  const valid = Object.entries(rates ?? {}).filter(
    ([code, rate]) => CURRENCY_CODE.test(code) && Number.isFinite(rate) && rate > 0
  );
  if (!valid.length) {
    return 0;
  }
  await db.batch(
    valid.map(([code, rate]) =>
      db
        .prepare(
          `INSERT INTO exchange_rates (currency_code, rate, updated_at) VALUES (?, ?, ?)
           ON CONFLICT (currency_code) DO UPDATE
             SET rate = excluded.rate, updated_at = excluded.updated_at`
        )
        .bind(code, rate, now)
    )
  );
  return valid.length;
};

const isRefreshTime = (scheduledTime) => {
  const time = new Date(scheduledTime);
  return time.getUTCHours() === REFRESH_HOUR && time.getUTCMinutes() < 15;
};

const hasRates = async (db) =>
  Boolean(await db.prepare("SELECT 1 FROM exchange_rates LIMIT 1").first());

// Takes the latest rates once a day, or now while none are stored.
const refreshRates = async (env, scheduledTime, fetcher = fetch) => {
  const appId = env.OPEN_EXCHANGE_RATES_APP_ID;
  if (!appId || (!isRefreshTime(scheduledTime) && (await hasRates(env.DB)))) {
    return 0;
  }
  const response = await fetcher(RATES_URL, { headers: { Authorization: `Token ${appId}` } });
  if (!response.ok) {
    throw new Error(`Open Exchange Rates answered ${response.status}`);
  }
  const { rates } = await response.json();
  const stored = await storeRates(env.DB, rates, scheduledTime);
  console.log(`Exchange rates: ${stored} stored`);
  return stored;
};

const routes = [
  {
    name: "exchange-rates",
    limiter: "SETTINGS_LIMITER",
    signedIn: true,
    matches: (request, url) => request.method === "GET" && url.pathname === EXCHANGE_RATES_PATH,
    handle: async ({ env }) => json(await readRates(env.DB)),
  },
];

const jobs = [
  {
    name: "exchange-rates",
    cron: EVERY_15_MINUTES,
    run: (env, controller) => refreshRates(env, controller.scheduledTime),
  },
];

export { EXCHANGE_RATES_PATH, jobs, readRates, refreshRates, routes, storeRates };
