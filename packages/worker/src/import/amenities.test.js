import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { testD1 } from "../test-d1.js";
import { upsertChargers } from "../db.js";

import { listJobs, runStep, SOURCE } from "./amenities.js";

// The clock is fixed: listJobs lists at most daily (by Date.now()).
const NOW = Date.UTC(2026, 10, 24, 12);
const DAY_MS = 24 * 60 * 60 * 1000;
beforeEach(() => {
  setSystemTime(new Date(NOW));
});
afterEach(() => {
  setSystemTime();
});

const db = () => {
  const database = testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0003_live_status.sql",
    "../migrations/0006_charger_amenities.sql"
  );
  return { ...database, batch: (statements) => Promise.all(statements.map((s) => s.run())) };
};

const charger = (sourceId, lat, lng) => ({
  source: "ocm",
  sourceId,
  country: "HU",
  name: `Charger ${sourceId}`,
  lat,
  lng,
  address: "",
  maxPowerKw: 50,
  connectors: [{ type: "ccs2", powerKw: 50, quantity: 1 }],
});

describe("amenities listJobs", () => {
  test("lists busy region cells before sparse ones, drops outside-region jobs, and re-prioritizes queued jobs", async () => {
    const env = { DB: db() };
    await upsertChargers(
      env.DB,
      [
        // A busy cell around Budapest: 100 chargers.
        ...Array.from({ length: 100 }, (_, index) =>
          charger(`busy-${index}`, 47 + (index % 10) / 100, 19 + Math.floor(index / 10) / 100)
        ),
        // A sparse cell in the region.
        ...Array.from({ length: 10 }, (_, index) =>
          charger(`sparse-${index}`, 47.9 - index / 100, 30.9)
        ),
        // A quiet cell in the region: a single charger.
        charger("quiet-1", 43.5, 15.5),
        // Outside REGION (e.g. the rest of the world's Open Charge Map
        // chargers): the OSM extracts have no cell file for it.
        charger("outside-1", 34.5, -84.5),
      ],
      NOW
    );
    // A job queued before the filter for an outside-region cell.
    await env.DB.prepare("INSERT INTO import_jobs (source, area, priority) VALUES (?, ?, ?)")
      .bind(SOURCE, "34,-84", 5)
      .run();

    const jobs = await listJobs(env);
    // The cells come in whatever order the grouping answers.
    expect(jobs.toSorted((a, b) => a.area.localeCompare(b.area))).toEqual([
      { source: SOURCE, area: "43,15", priority: 5 },
      { source: SOURCE, area: "47,19", priority: 3 },
      { source: SOURCE, area: "47,30", priority: 4 },
    ]);

    // The runner queues the listed jobs (import/index.js ensureJobs).
    for (const { source, area, priority } of jobs) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO import_jobs (source, area, priority) VALUES (?, ?, ?)"
      )
        .bind(source, area, priority)
        .run();
    }

    // The first listing queued the jobs; the next one (a day later) only
    // updates their turn, keeping any progress.
    await env.DB.prepare(
      "UPDATE import_jobs SET cursor = 'underway', priority = 4 WHERE source = ? AND area = ?"
    )
      .bind(SOURCE, "47,19")
      .run();
    // Not again the same day.
    expect(await listJobs(env)).toEqual([]);
    setSystemTime(new Date(NOW + DAY_MS));
    await listJobs(env);
    const priorities = await env.DB.prepare(
      "SELECT area, priority, cursor FROM import_jobs WHERE source = ? ORDER BY area"
    )
      .bind(SOURCE)
      .all();
    expect(priorities.results).toEqual([
      { area: "43,15", priority: 5, cursor: null },
      { area: "47,19", priority: 3, cursor: "underway" },
      { area: "47,30", priority: 4, cursor: null },
    ]);
  });
});

describe("amenities runStep", () => {
  const DATA_TIME = Date.UTC(2026, 10, 20);
  const manifest = { timestamp: new Date(DATA_TIME).toISOString(), cells: ["47,19"] };
  // An R2 bucket with the given objects (key → JSON value).
  const fakeBucket = (objects) => ({
    get: async (key) => (key in objects ? { json: async () => objects[key] } : null),
  });
  const masks = async (env) =>
    (await env.DB.prepare("SELECT source_id, amenities FROM chargers ORDER BY source_id").all())
      .results;
  const job = (overrides) => ({ source: SOURCE, area: "47,19", cursor: null, ...overrides });

  test("reads a cell's places from its file, and writes only changed masks", async () => {
    const env = { DB: db() };
    await upsertChargers(env.DB, [charger("1", 47.1, 19.1), charger("2", 47.2, 19.2)], NOW);
    env.OSM = fakeBucket({
      "manifest.json": manifest,
      "cells/47,19.json": { chargers: [], places: [{ bit: 2, lat: 47.1001, lng: 19.1001 }] },
    });

    expect(await runStep(env, job())).toEqual({ done: true });
    expect(await masks(env)).toEqual([
      { source_id: "1", amenities: 2 },
      { source_id: "2", amenities: 0 },
    ]);
  });

  test("looks up a busy cell in one step, from its file", async () => {
    const env = { DB: db() };
    await upsertChargers(
      env.DB,
      Array.from({ length: 100 }, (_, index) =>
        charger(`busy-${index}`, 47 + (index % 10) / 100, 19 + Math.floor(index / 10) / 100)
      ),
      NOW
    );
    env.OSM = fakeBucket({
      "manifest.json": manifest,
      "cells/47,19.json": { places: [{ bit: 1, lat: 47, lng: 19 }] },
    });

    expect(await runStep(env, job())).toEqual({ done: true });
    const unchecked = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM chargers WHERE amenities IS NULL"
    ).first();
    expect(unchecked.count).toBe(0);
  });

  test("skips a cell whose data is older than its last import", async () => {
    const env = { DB: db() };
    await upsertChargers(env.DB, [charger("1", 47.1, 19.1)], NOW);
    env.OSM = fakeBucket({ "manifest.json": manifest });

    expect(await runStep(env, job({ finished_at: DATA_TIME + DAY_MS }))).toEqual({ done: true });
    expect(await masks(env)).toEqual([{ source_id: "1", amenities: null }]);
  });

  test("fails on a missing or broken file, keeping the masks", async () => {
    const env = { DB: db() };
    await upsertChargers(env.DB, [charger("1", 47.1, 19.1)], NOW);
    await env.DB.prepare("UPDATE chargers SET amenities = 3").run();

    env.OSM = fakeBucket({ "cells/47,19.json": { places: [] } });
    await expect(runStep(env, job())).rejects.toThrow("OSM file missing: manifest.json");
    env.OSM = fakeBucket({ "manifest.json": manifest });
    await expect(runStep(env, job())).rejects.toThrow("OSM file missing: cells/47,19.json");
    env.OSM = fakeBucket({ "manifest.json": manifest, "cells/47,19.json": { chargers: [] } });
    await expect(runStep(env, job())).rejects.toThrow("OSM file has no places: cells/47,19.json");
    expect(await masks(env)).toEqual([{ source_id: "1", amenities: 3 }]);
  });
});
