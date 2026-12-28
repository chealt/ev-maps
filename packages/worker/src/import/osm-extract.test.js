import { describe, expect, test } from "bun:test";
import { testD1 } from "../test-d1.js";
import { decideDispatch, runExtractCheck } from "./osm-extract.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = Date.UTC(2026, 11, 20, 12);

describe("osm extract decideDispatch", () => {
  test("does nothing while the manifest is under a week old", () => {
    expect(
      decideDispatch({ manifestTime: NOW - 6 * DAY_MS, lastDispatchAt: null, now: NOW })
    ).toEqual({ action: "fresh", misses: 0 });
  });

  test("is due when the manifest is stale or missing and nothing was dispatched since", () => {
    expect(
      decideDispatch({ manifestTime: NOW - 8 * DAY_MS, lastDispatchAt: null, now: NOW })
    ).toEqual({ action: "due", misses: 0 });
    expect(decideDispatch({ manifestTime: null, lastDispatchAt: null, now: NOW }).action).toBe(
      "due"
    );
    // The last dispatch worked (a newer manifest), and a week has passed.
    expect(
      decideDispatch({
        manifestTime: NOW - 8 * DAY_MS,
        lastDispatchAt: NOW - 8 * DAY_MS - HOUR_MS,
        misses: 1,
        now: NOW,
      })
    ).toEqual({ action: "due", misses: 0 });
  });

  test("waits a few hours after a dispatch", () => {
    expect(
      decideDispatch({
        manifestTime: NOW - 8 * DAY_MS,
        lastDispatchAt: NOW - 6 * HOUR_MS,
        now: NOW,
      })
    ).toEqual({ action: "waiting", misses: 0 });
  });

  test("retries when the manifest isn't newer hours after a dispatch, reporting repeated misses", () => {
    const stale = { manifestTime: NOW - 8 * DAY_MS, lastDispatchAt: NOW - 8 * HOUR_MS, now: NOW };
    expect(decideDispatch({ ...stale, misses: 0 })).toEqual({
      action: "retry",
      misses: 1,
      report: false,
    });
    expect(decideDispatch({ ...stale, misses: 1 })).toEqual({
      action: "retry",
      misses: 2,
      report: true,
    });
    expect(decideDispatch({ ...stale, manifestTime: null, misses: 2 }).report).toBe(true);
  });
});

describe("osm extract runExtractCheck", () => {
  const db = () => testD1("../migrations/0003_live_status.sql");
  const bucket = (uploaded) => ({
    head: async (key) =>
      key === "manifest.json" && uploaded ? { uploaded: new Date(uploaded) } : null,
  });
  const adminDb = () => {
    const errors = [];
    return {
      errors,
      prepare: () => ({ bind: (...values) => ({ run: async () => errors.push(values) }) }),
    };
  };

  test("skips without the bucket or the token", async () => {
    let dispatched = 0;
    const dispatch = async () => dispatched++;
    expect(await runExtractCheck({ DB: db(), OSM_WORKFLOW_TOKEN: "t" }, { dispatch })).toEqual({
      action: "skipped",
    });
    expect(await runExtractCheck({ DB: db(), OSM: bucket(null) }, { dispatch })).toEqual({
      action: "skipped",
    });
    expect(dispatched).toBe(0);
  });

  test("dispatches when stale, waits, then retries and records an error after repeated misses", async () => {
    const tokens = [];
    const dispatch = async (token) => tokens.push(token);
    const env = {
      DB: db(),
      ADMIN_DB: adminDb(),
      OSM: bucket(NOW - 8 * DAY_MS),
      OSM_WORKFLOW_TOKEN: "token",
    };

    expect((await runExtractCheck(env, { now: NOW, dispatch })).action).toBe("due");
    expect((await runExtractCheck(env, { now: NOW + HOUR_MS, dispatch })).action).toBe("waiting");
    expect((await runExtractCheck(env, { now: NOW + 8 * HOUR_MS, dispatch })).action).toBe("retry");
    expect(env.ADMIN_DB.errors).toHaveLength(0);
    expect((await runExtractCheck(env, { now: NOW + 16 * HOUR_MS, dispatch })).report).toBe(true);
    expect(tokens).toEqual(["token", "token", "token"]);
    expect(env.ADMIN_DB.errors).toHaveLength(1);

    // The workflow ran: the manifest is newer than the last dispatch.
    env.OSM = bucket(NOW + 17 * HOUR_MS);
    expect((await runExtractCheck(env, { now: NOW + 18 * HOUR_MS, dispatch })).action).toBe(
      "fresh"
    );
    expect(tokens).toHaveLength(3);
  });

  test("keeps the dispatch time when the dispatch fails, so it isn't retried every run", async () => {
    const env = { DB: db(), ADMIN_DB: adminDb(), OSM: bucket(null), OSM_WORKFLOW_TOKEN: "t" };
    const failing = async () => {
      throw new Error("OSM workflow dispatch failed: 401");
    };
    await expect(runExtractCheck(env, { now: NOW, dispatch: failing })).rejects.toThrow("401");
    expect((await runExtractCheck(env, { now: NOW + HOUR_MS, dispatch: failing })).action).toBe(
      "waiting"
    );
  });
});
