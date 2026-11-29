import { describe, expect, test } from "bun:test";
import { readRates, refreshRates, storeRates } from "./exchange-rates.js";
import { testD1 } from "./test-d1.js";

const createDb = () => testD1("../migrations/0015_exchange_rates.sql");
// 04:00 UTC, the daily refresh, and an hour later.
const REFRESH = Date.UTC(2026, 10, 2, 4);
const LATER = REFRESH + 60 * 60 * 1000;

const fakeFetch = (rates, calls = []) => {
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ base: "USD", rates }));
  };
  return { fetcher, calls };
};

describe("storeRates and readRates", () => {
  test("keeps each currency's latest rate and skips what isn't one", async () => {
    const db = createDb();
    expect(await readRates(db)).toEqual({ rates: null, updatedAt: null });
    await storeRates(db, { EUR: 0.9, PLN: 4, bad: 1, HUF: -1, CZK: "x" }, 1);
    await storeRates(db, { EUR: 0.92 }, 2);
    expect(await readRates(db)).toEqual({ rates: { EUR: 0.92, PLN: 4 }, updatedAt: 2 });
  });
});

describe("refreshRates", () => {
  test("does nothing without the app ID", async () => {
    const { fetcher, calls } = fakeFetch({ EUR: 0.9 });
    expect(await refreshRates({ DB: createDb() }, REFRESH, fetcher)).toBe(0);
    expect(calls).toEqual([]);
  });

  test("takes the rates while none are stored, then only once a day", async () => {
    const env = { DB: createDb(), OPEN_EXCHANGE_RATES_APP_ID: "id" };
    const { fetcher, calls } = fakeFetch({ EUR: 0.9, PLN: 4 });
    expect(await refreshRates(env, LATER, fetcher)).toBe(2);
    expect(calls[0].init.headers.Authorization).toBe("Token id");
    expect(await refreshRates(env, LATER + 15 * 60 * 1000, fetcher)).toBe(0);
    expect(await refreshRates(env, REFRESH + 24 * 60 * 60 * 1000, fetcher)).toBe(2);
    expect(calls).toHaveLength(2);
  });

  test("fails when Open Exchange Rates does", async () => {
    const env = { DB: createDb(), OPEN_EXCHANGE_RATES_APP_ID: "id" };
    const fetcher = async () => new Response("", { status: 401 });
    await expect(refreshRates(env, REFRESH, fetcher)).rejects.toThrow("401");
  });
});
