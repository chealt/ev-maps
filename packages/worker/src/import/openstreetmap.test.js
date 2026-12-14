import { describe, expect, test } from "bun:test";
import { testD1 } from "../test-d1.js";
import { upsertChargers } from "../db.js";
import { runStep, SOURCE } from "./openstreetmap.js";

const DATA_TIME = Date.UTC(2026, 11, 10);
const DAY_MS = 24 * 60 * 60 * 1000;

const db = () =>
  testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0003_live_status.sql",
    "../migrations/0006_charger_amenities.sql"
  );

// An R2 bucket with the given objects (key → JSON value).
const fakeBucket = (objects) => ({
  get: async (key) => (key in objects ? { json: async () => objects[key] } : null),
});

const manifest = { timestamp: new Date(DATA_TIME).toISOString(), cells: ["47,19"] };

const budapestNode = {
  type: "node",
  id: 1,
  lat: 47.5,
  lon: 19.05,
  tags: {
    amenity: "charging_station",
    name: "Budapest",
    "socket:type2_combo": "2",
    "socket:type2_combo:output": "150 kW",
  },
};
const budapestWay = {
  type: "way",
  id: 2,
  center: { lat: 47.4, lon: 19.1 },
  tags: { amenity: "charging_station", operator: "MOL Plugee" },
};

const osmIds = async (env) =>
  (
    await env.DB.prepare("SELECT source_id FROM chargers WHERE source = ? ORDER BY source_id")
      .bind(SOURCE)
      .all()
  ).results.map((row) => row.source_id);

// A database with a charger the cell's file no longer lists.
const withStaleCharger = async () => {
  const env = { DB: db() };
  await upsertChargers(
    env.DB,
    [{ source: SOURCE, sourceId: "node/9", name: "Gone", lat: 47.2, lng: 19.2, connectors: [] }],
    DATA_TIME - DAY_MS * 7
  );
  return env;
};

const job = (overrides) => ({
  source: SOURCE,
  area: "47,19",
  started_at: DATA_TIME + DAY_MS,
  ...overrides,
});

describe("openstreetmap runStep from R2", () => {
  test("imports the cell's chargers and removes the ones it no longer lists", async () => {
    const env = await withStaleCharger();
    env.OSM = fakeBucket({
      "manifest.json": manifest,
      "cells/47,19.json": { chargers: [budapestNode, budapestWay], places: [] },
    });

    expect(await runStep(env, job({ finished_at: DATA_TIME - DAY_MS }))).toEqual({ done: true });

    expect(await osmIds(env)).toEqual(["node/1", "way/2"]);
    const node = await env.DB.prepare(
      "SELECT name, country, max_power_kw FROM chargers WHERE source_id = 'node/1'"
    ).first();
    expect(node).toEqual({ name: "Budapest", country: "HU", max_power_kw: 150 });
  });

  test("skips a cell whose data is older than its last import", async () => {
    const env = await withStaleCharger();
    env.OSM = fakeBucket({
      "manifest.json": manifest,
      "cells/47,19.json": { chargers: [], places: [] },
    });

    expect(await runStep(env, job({ finished_at: DATA_TIME + 1 }))).toEqual({ done: true });

    expect(await osmIds(env)).toEqual(["node/9"]);
  });

  test("fails on a missing manifest or cell file, keeping the cell's chargers", async () => {
    const env = await withStaleCharger();

    env.OSM = fakeBucket({ "cells/47,19.json": { chargers: [] } });
    await expect(runStep(env, job())).rejects.toThrow("OSM file missing: manifest.json");

    env.OSM = fakeBucket({ "manifest.json": manifest });
    await expect(runStep(env, job())).rejects.toThrow("OSM file missing: cells/47,19.json");

    env.OSM = fakeBucket({ "manifest.json": { cells: [] }, "cells/47,19.json": { chargers: [] } });
    await expect(runStep(env, job())).rejects.toThrow("OSM manifest has no timestamp");

    expect(await osmIds(env)).toEqual(["node/9"]);
  });
});
