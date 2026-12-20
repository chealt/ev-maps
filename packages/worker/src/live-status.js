// Live availability: how many of a charger's points are free, occupied or out
// of service. Sources that publish it are polled every few minutes (the */5
// cron, or less often for some), and each source's statuses are stored as a
// few snapshot rows (charger_status_snapshots, split by charger ID), so a
// refresh is a few writes. The page asks for the chargers it shows:
// GET /api/chargers/status?ids=eipa:1,ocm:2.

import { POINT_POOLS_KEY, downloadEipa } from "./import/eipa.js";
import { PASSES, POINT_STATIONS_KEY, downloadCsv } from "./import/irve.js";
import { EVERY_5_MINUTES } from "@ev-maps/admin/crons.js";
import { gatherEipaPrices } from "./charger-prices.js";
import { recordWorkerError } from "@ev-maps/admin/errors.js";
import { partOf, splitByPart } from "./partitions.js";
import { loadSourceMetadata } from "./source-metadata.js";

const STATUS_PATH = "/api/chargers/status";
// The page asks for the chargers on the map in batches of up to this many.
const MAX_IDS = 100;
// The browser keeps an answer this long (only the browser: it's for a
// signed-in user); the snapshots change every few minutes anyway.
const STATUS_CACHE_CONTROL = "private, max-age=60";
// A Worker instance keeps the snapshot parts it read this long.
const SNAPSHOT_MAX_AGE_MS = 60 * 1000;
// The */5 cron's interval; sources refresh every multiple of it.
const CRON_MINUTES = 5;

// EIPA: a point's `availability` 0 is out of service; otherwise `status` 1 is
// free and 0 occupied. Points without a status count only in the total.
const countEipaStatuses = (data, pointPools) => {
  const byCharger = {};
  for (const { point_id: pointId, status } of data) {
    const poolId = pointPools[pointId];
    if (poolId === undefined) {
      continue;
    }
    const counts = (byCharger[`eipa:${poolId}`] ??= [0, 0, 0, 0]);
    counts[3]++;
    if (!status) {
      continue;
    }
    if (status.availability === 0) {
      counts[2]++;
    } else if (status.status === 1) {
      counts[0]++;
    } else if (status.status === 0) {
      counts[1]++;
    }
  }
  return byCharger;
};

// France: a point's `etat_pdc` hors_service is out of service; otherwise
// `occupation_pdc` libre is free, and occupe or reserve occupied. Every point
// the static register lists counts in the total; stations with no known
// status at all are left out.
const countIrveStatuses = async (rows, pointStations) => {
  const totals = {};
  for (const station of Object.values(pointStations)) {
    totals[station] = (totals[station] ?? 0) + 1;
  }
  const byCharger = {};
  for await (const row of rows) {
    const station = pointStations[row.id_pdc_itinerance];
    if (station === undefined) {
      continue;
    }
    const id = `irve:${station}`;
    if (row.etat_pdc === "hors_service") {
      (byCharger[id] ??= [0, 0, 0, totals[station]])[2]++;
    } else if (row.occupation_pdc === "libre") {
      (byCharger[id] ??= [0, 0, 0, totals[station]])[0]++;
    } else if (row.occupation_pdc === "occupe" || row.occupation_pdc === "reserve") {
      (byCharger[id] ??= [0, 0, 0, totals[station]])[1]++;
    }
  }
  return byCharger;
};

const IRVE_DYNAMIC_URL =
  "https://proxy.transport.data.gouv.fr/resource/consolidation-nationale-irve-dynamique";

const irveStatuses = async (env) => {
  const passes = await Promise.all(
    Array.from({ length: PASSES }, (_, pass) =>
      loadSourceMetadata(env.DB, "irve", `${POINT_STATIONS_KEY}-${pass}`)
    )
  );
  if (passes.some((pass) => !pass)) {
    return null;
  }
  const pointStations = Object.assign({}, ...passes);
  return countIrveStatuses(await downloadCsv(IRVE_DYNAMIC_URL), pointStations);
};

// The same download gives the hourly prices (src/charger-prices.js).
const eipaStatuses = async (env, scheduledTime) => {
  const pointPools = await loadSourceMetadata(env.DB, "eipa", POINT_POOLS_KEY);
  if (!pointPools) {
    return null;
  }
  const { data } = await downloadEipa(env, "dynamic");
  try {
    await gatherEipaPrices(env, data, pointPools, scheduledTime);
  } catch (error) {
    console.error("Prices: eipa failed:", error.message);
    await recordWorkerError(env, error, { context: "prices eipa" });
  }
  return countEipaStatuses(data, pointPools);
};

// Sources with live statuses, if their credentials are set, and how often to
// refresh each (a multiple of CRON_MINUTES).
const STATUS_SOURCES = [
  { source: "eipa", isConfigured: (env) => env.EIPA_TOKEN, everyMinutes: 5, load: eipaStatuses },
  // A public government service: every 15 minutes is plenty.
  { source: "irve", isConfigured: () => true, everyMinutes: 15, load: irveStatuses },
];

const isDue = ({ everyMinutes }, scheduledTime) =>
  (Math.floor(new Date(scheduledTime).getUTCMinutes() / CRON_MINUTES) * CRON_MINUTES) %
    everyMinutes ===
  0;

const saveSnapshot = async (env, source, statuses) => {
  const now = Date.now();
  await env.DB.batch(
    splitByPart(statuses).map((data, part) =>
      env.DB.prepare(
        `INSERT INTO charger_status_snapshots (source, part, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (source, part) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
      ).bind(source, part, JSON.stringify(data), now)
    )
  );
};

// Cloudflare drops a connection now and then, with "Network connection
// lost.": the request the source was reading (EIPA's live file, or the D1
// lookup before it) is gone, but asking again usually works, so the refresh
// gets one more try before it records the failure.
const NETWORK_LOST = "Network connection lost.";

const loadStatuses = async (status, env, scheduledTime) => {
  try {
    return await status.load(env, scheduledTime);
  } catch (error) {
    if (error?.message !== NETWORK_LOST) {
      throw error;
    }
    return status.load(env, scheduledTime);
  }
};

// Refreshes the sources due at `scheduledTime` (every source without one).
const refreshStatuses = async (env, scheduledTime) => {
  for (const status of STATUS_SOURCES) {
    if (!status.isConfigured(env) || (scheduledTime && !isDue(status, scheduledTime))) {
      continue;
    }
    try {
      const statuses = await loadStatuses(status, env, scheduledTime);
      if (statuses) {
        await saveSnapshot(env, status.source, statuses);
        console.log(`Statuses: ${status.source} ${Object.keys(statuses).length} chargers`);
      }
    } catch (error) {
      // A download's error may say how long it ran (see downloadEipa).
      const duration = Number.isFinite(error?.durationMs)
        ? ` after ${(error.durationMs / 1000).toFixed(1)}s`
        : "";
      console.error(`Statuses: ${status.source} failed${duration}:`, error.message);
      await recordWorkerError(env, error, { context: `statuses ${status.source}${duration}` });
    }
  }
};

const snapshots = new Map();

// One part of a source's statuses, kept for a minute.
const snapshotOf = async (env, source, part) => {
  const key = `${source}:${part}`;
  const cached = snapshots.get(key);
  if (cached && Date.now() - cached.readAt < SNAPSHOT_MAX_AGE_MS) {
    return cached;
  }
  const row = await env.DB.prepare(
    "SELECT data, updated_at FROM charger_status_snapshots WHERE source = ? AND part = ?"
  )
    .bind(source, part)
    .first();
  const snapshot = {
    statuses: row ? JSON.parse(row.data) : {},
    updatedAt: row?.updated_at ?? null,
    readAt: Date.now(),
  };
  snapshots.set(key, snapshot);
  return snapshot;
};

// { statuses: { "eipa:1": { available, occupied, outOfService, total, updatedAt } } }
// for the requested IDs that have one.
const statusResponse = async (request, env) => {
  const ids = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .filter(Boolean)
    .slice(0, MAX_IDS);
  const statuses = {};
  for (const id of ids) {
    const source = id.split(":")[0];
    if (!STATUS_SOURCES.some((status) => status.source === source)) {
      continue;
    }
    const snapshot = await snapshotOf(env, source, partOf(id));
    const counts = snapshot.statuses[id];
    if (counts) {
      const [available, occupied, outOfService, total] = counts;
      statuses[id] = { available, occupied, outOfService, total, updatedAt: snapshot.updatedAt };
    }
  }
  return new Response(JSON.stringify({ statuses }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": STATUS_CACHE_CONTROL,
    },
  });
};

const routes = [
  {
    name: "status",
    limiter: "STATUS_LIMITER",
    signedIn: true,
    matches: (request, url) => request.method === "GET" && url.pathname === STATUS_PATH,
    handle: ({ request, env }) => statusResponse(request, env),
  },
];

const jobs = [
  {
    name: "statuses",
    cron: EVERY_5_MINUTES,
    run: (env, controller) => refreshStatuses(env, controller.scheduledTime),
  },
];

export {
  STATUS_PATH,
  countEipaStatuses,
  countIrveStatuses,
  isDue,
  jobs,
  refreshStatuses,
  routes,
  statusResponse,
};
