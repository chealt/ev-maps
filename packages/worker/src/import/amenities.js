// Looks up which kinds of places (src/amenities.js) are next to each charger,
// from OpenStreetMap: one job per 1°×1° grid cell that has chargers,
// refreshed like the chargers, from the cell's places in the per-cell files
// of the OSM R2 bucket (see import/openstreetmap.js).

import { amenityMasks } from "../amenities.js";
import { loadSourceMetadata, saveSourceMetadata } from "../source-metadata.js";
import { cellKey, dataTime, MANIFEST_KEY, readJson, REGION } from "./openstreetmap.js";

const SOURCE = "amenities";
// After the chargers' own imports, and before the sparse cells: the places
// next to chargers matter most where the chargers (and the users, and their
// routes) are, so cells with more chargers are imported first, instead of
// all cells in coordinate order.
const PRIORITY_BUSY = 3;
const PRIORITY_SPARSE = 4;
const PRIORITY_QUIET = 5;
// A cell with at least this many chargers is busy: imported first.
const BUSY_CELL_CHARGERS = 100;
// Below this a cell barely has chargers to look around: after the sparse ones.
const QUIET_CELL_CHARGERS = 10;
// Finding the cells with chargers reads every charger, so at most daily.
const LIST_EVERY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 50;

const cellBounds = (area) => {
  const [south, west] = area.split(",").map(Number);
  return { south, west, north: south + 1, east: west + 1 };
};

// The OSM extracts cover only REGION, so cells outside it have no files to
// read. Removes the jobs older runs queued for them (e.g. the rest of the
// world's Open Charge Map chargers).
const deleteOutsideRegionJobs = (env) =>
  env.DB.prepare(
    `DELETE FROM import_jobs
     WHERE source = ?
       AND (CAST(substr(area, 1, instr(area, ',') - 1) AS INTEGER) < ?
         OR CAST(substr(area, 1, instr(area, ',') - 1) AS INTEGER) >= ?
         OR CAST(substr(area, instr(area, ',') + 1) AS INTEGER) < ?
         OR CAST(substr(area, instr(area, ',') + 1) AS INTEGER) >= ?)`
  )
    .bind(SOURCE, REGION.south, REGION.north, REGION.west, REGION.east)
    .run();

const listJobs = async (env) => {
  await deleteOutsideRegionJobs(env);
  const listed = await loadSourceMetadata(env.DB, SOURCE, "listed");
  if (Date.now() - (listed?.at ?? 0) < LIST_EVERY_MS) {
    return [];
  }
  // floor() for negative coordinates too, without SQLite's math functions.
  const { results } = await env.DB.prepare(
    `SELECT CAST(lat + 1000 AS INTEGER) - 1000 AS south,
                     CAST(lng + 1000 AS INTEGER) - 1000 AS west,
                     COUNT(*) AS chargers
     FROM chargers
     WHERE lat >= ? AND lat < ? AND lng >= ? AND lng < ?
     GROUP BY south, west`
  )
    .bind(REGION.south, REGION.north, REGION.west, REGION.east)
    .all();
  await saveSourceMetadata(env.DB, SOURCE, "listed", { at: Date.now() });
  const jobs = results.map(({ south, west, chargers }) => ({
    source: SOURCE,
    area: `${south},${west}`,
    priority:
      chargers >= BUSY_CELL_CHARGERS
        ? PRIORITY_BUSY
        : chargers >= QUIET_CELL_CHARGERS
          ? PRIORITY_SPARSE
          : PRIORITY_QUIET,
  }));
  // Already-queued jobs keep their place (a cursor in progress); only their
  // turn changes, e.g. as chargers move between cells.
  for (let index = 0; index < jobs.length; index += BATCH_SIZE) {
    await env.DB.batch(
      jobs
        .slice(index, index + BATCH_SIZE)
        .map(({ area, priority }) =>
          env.DB.prepare("UPDATE import_jobs SET priority = ? WHERE source = ? AND area = ?").bind(
            priority,
            SOURCE,
            area
          )
        )
    );
  }
  return jobs;
};

const chargersInCell = async (db, { south, west, north, east }) => {
  const { results } = await db
    .prepare(
      `SELECT chargers.rid, chargers.lat, chargers.lng, chargers.amenities
       FROM chargers_rtree JOIN chargers ON chargers.rid = chargers_rtree.id
       WHERE chargers_rtree.min_lat >= ? AND chargers_rtree.max_lat < ?
         AND chargers_rtree.min_lng >= ? AND chargers_rtree.max_lng < ?`
    )
    .bind(south, north, west, east)
    .all();
  return results;
};

// The cell's places ([{ bit, lat, lng }]) from the bucket, or null when its
// data is older than the cell's last import (nothing new to look at). A
// missing file is an error, not "no places": that would clear every
// charger's amenities.
const readPlaces = async (bucket, job) => {
  const time = dataTime(await readJson(bucket, MANIFEST_KEY));
  if (job.finished_at && time < job.finished_at) {
    return null;
  }
  const cell = await readJson(bucket, cellKey(job.area));
  if (!Array.isArray(cell.places)) {
    throw new Error(`OSM file has no places: ${cellKey(job.area)}`);
  }
  return cell.places;
};

// Looks at a whole cell's places in one step, and writes the masks of its
// chargers that changed.
const runStep = async (env, job) => {
  const bounds = cellBounds(job.area);
  const chargers = await chargersInCell(env.DB, bounds);
  if (!chargers.length) {
    return { done: true };
  }
  const places = await readPlaces(env.OSM, job);
  if (!places) {
    console.log(`Amenities: ${job.area} skipped, no newer OSM data`);
    return { done: true };
  }
  const masks = amenityMasks(chargers, places, (bounds.south + bounds.north) / 2);
  const changed = chargers
    .map((charger, index) => ({ rid: charger.rid, mask: masks[index], before: charger.amenities }))
    .filter(({ mask, before }) => mask !== before);
  for (let index = 0; index < changed.length; index += BATCH_SIZE) {
    await env.DB.batch(
      changed
        .slice(index, index + BATCH_SIZE)
        .map(({ rid, mask }) =>
          env.DB.prepare("UPDATE chargers SET amenities = ? WHERE rid = ?").bind(mask, rid)
        )
    );
  }
  console.log(
    `Amenities: ${job.area}: ${places.length} places, ${changed.length} of ${chargers.length} chargers changed`
  );
  return { done: true };
};

export { listJobs, runStep, SOURCE };
