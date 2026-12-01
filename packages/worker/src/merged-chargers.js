// The chargers as the map shows them, for the admin pages (#534): a source's
// row merged with the other sources' records of the same charger nearby
// (src/duplicates.js), so an EIPA charger without a name has the name its
// OpenStreetMap record gives it, as on the map.

import { toClientCharger } from "./db.js";
import { mergeDuplicates } from "./duplicates.js";

// Records further than this from a charger can't be its duplicates
// (duplicates.js merges within 60 m); about 110 m north to south.
const NEARBY_DEGREES = 0.001;
const MAX_NEARBY = 50;

// "source:sourceId" as [source, sourceId]; a source ID may have colons.
const splitChargerId = (id) => {
  const [source, ...rest] = id.split(":");
  return [source, rest.join(":")];
};

// The rows of the IDs, in one query.
const rowsOf = async (db, ids) => {
  const { results } = await db
    .prepare(
      `SELECT c.* FROM json_each(?) j JOIN chargers c
         ON c.source = json_extract(j.value, '$[0]') AND c.source_id = json_extract(j.value, '$[1]')`
    )
    .bind(JSON.stringify(ids.map(splitChargerId)))
    .all();
  return results;
};

const nearbyRows = async (db, { lat, lng }) => {
  const lngDegrees = NEARBY_DEGREES / Math.max(Math.cos((lat * Math.PI) / 180), 0.1);
  const { results } = await db
    .prepare(
      `SELECT c.* FROM chargers_rtree r JOIN chargers c ON c.rid = r.id
       WHERE r.max_lat >= ? AND r.min_lat <= ? AND r.max_lng >= ? AND r.min_lng <= ?
       LIMIT ?`
    )
    .bind(
      lat - NEARBY_DEGREES,
      lat + NEARBY_DEGREES,
      lng - lngDegrees,
      lng + lngDegrees,
      MAX_NEARBY
    )
    .all();
  return results;
};

// The merged charger of a row: its group among the records nearby. Every
// merged charger has `ids` and `sources`, a single record's too.
const mergedOfRow = async (db, row) => {
  const id = `${row.source}:${row.source_id}`;
  const nearby = await nearbyRows(db, row);
  const records = nearby.some((other) => other.rid === row.rid) ? nearby : [row, ...nearby];
  const merged = mergeDuplicates(records.map(toClientCharger)).find(
    (charger) => charger.id === id || charger.ids?.includes(id)
  );
  return { ...merged, ids: merged.ids ?? [merged.id], sources: merged.sources ?? [merged.source] };
};

// The merged chargers of the IDs, as a Map from each ID (that has a row) to
// its merged charger.
const mergedChargers = async (db, ids) => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) {
    return new Map();
  }
  const rows = await rowsOf(db, unique);
  return new Map(
    await Promise.all(
      rows.map(async (row) => [`${row.source}:${row.source_id}`, await mergedOfRow(db, row)])
    )
  );
};

// The name the map shows: the merged name, else its operator.
const displayName = (charger) => charger?.name || charger?.operator || null;

// The items with their charger's merged name (`key` is their charger ID's
// field), keeping theirs when the charger is gone.
const withMergedNames = async (db, items, key = "chargerId") => {
  const merged = await mergedChargers(
    db,
    items.map((item) => item[key])
  );
  return items.map((item) => ({
    ...item,
    chargerName: displayName(merged.get(item[key])) ?? item.chargerName ?? null,
  }));
};

export { displayName, mergedChargers, splitChargerId, withMergedNames };
