// Turns filtered OpenStreetMap data into the per-cell files the OSM import
// (src/import/openstreetmap.js) reads from the OSM R2 bucket: one
// `cells/<south>,<west>.json` per 1°×1° cell of its region and a
// `manifest.json`.
//
//   bun scripts/osm-cells.js --in <file.geojsonseq> --out <directory> --timestamp <ISO time>
//
// The input is `osmium export -f geojsonseq --add-unique-id=type_id` (or with
// `-a type,id`) of the charging stations and the kinds of places in
// src/amenities.js; the timestamp is the OSM data's time (e.g. the extract's
// `osmosis_replication_timestamp`). OpenStreetMap data is © OpenStreetMap
// contributors, licensed under the ODbL.

import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { AMENITIES, withMargin } from "../src/amenities.js";
import { cellKey, LICENSE, MANIFEST_KEY, REGION } from "../src/import/openstreetmap.js";

const ATTRIBUTION = "© OpenStreetMap contributors";
// About 10 cm: plenty for a map, and much shorter than full doubles.
const COORDINATE_DECIMALS = 6;
const TYPES = { n: "node", w: "way", r: "relation" };

const round = (value) => Number(value.toFixed(COORDINATE_DECIMALS));

const area = (south, west) => `${south},${west}`;

const regionCells = () => {
  const cells = [];
  for (let south = REGION.south; south < REGION.north; south++) {
    for (let west = REGION.west; west < REGION.east; west++) {
      cells.push(area(south, west));
    }
  }
  return cells;
};

const inRegion = (south, west) =>
  south >= REGION.south && south < REGION.north && west >= REGION.west && west < REGION.east;

// { type, id } from the feature's unique ID ("n123", or "node/123") or its
// `@type` and `@id` properties.
const featureId = (feature) => {
  const properties = feature.properties ?? {};
  if (properties["@type"] && properties["@id"] !== undefined) {
    return { type: properties["@type"], id: Number(properties["@id"]) };
  }
  const match = /^([nwr])(\d+)$|^(node|way|relation)\/(\d+)$/.exec(String(feature.id ?? ""));
  if (!match) {
    return null;
  }
  return match[1]
    ? { type: TYPES[match[1]], id: Number(match[2]) }
    : { type: match[3], id: Number(match[4]) };
};

// Every position of a geometry, at any depth.
const positions = (coordinates) =>
  typeof coordinates[0] === "number" ? [coordinates] : coordinates.flatMap(positions);

// The geometry's center: the point itself, or the mean of its vertices
// (without the closing vertex of a ring, which repeats the first).
const center = (geometry) => {
  if (!geometry?.coordinates) {
    return null;
  }
  const rings =
    geometry.type === "Polygon"
      ? geometry.coordinates
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates.flat()
        : null;
  const points = rings
    ? rings.flatMap((ring) => ring.slice(0, ring.length > 1 ? -1 : undefined))
    : positions(geometry.coordinates);
  if (!points.length) {
    return null;
  }
  const lon = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const lat = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
};

// The feature's tags: its properties without osmium's `@` attributes.
const tagsOf = (properties = {}) =>
  Object.fromEntries(Object.entries(properties).filter(([key]) => !key.startsWith("@")));

// The feature as an Overpass-like element: `lat`/`lon` for a node, `center`
// for a way or a relation.
const toElement = (feature, tags, point) => {
  const { type, id } = featureId(feature) ?? {};
  if (!type || !Number.isFinite(id)) {
    return null;
  }
  const location = { lat: round(point.lat), lon: round(point.lon) };
  return type === "node"
    ? { type, id, lat: location.lat, lon: location.lon, tags }
    : { type, id, center: location, tags };
};

// The places' bits in the feature's tags, e.g. 4 for a restaurant.
const placeBits = (tags) =>
  AMENITIES.filter(({ tag: [key, values] }) => values.includes(tags[key])).map(({ bit }) => bit);

// The cells whose bounds, with the amenities' margin, contain the point.
const placeCells = ({ lat, lng }) => {
  const cells = [];
  for (let south = Math.floor(lat) - 1; south <= Math.floor(lat) + 1; south++) {
    for (let west = Math.floor(lng) - 1; west <= Math.floor(lng) + 1; west++) {
      if (!inRegion(south, west)) {
        continue;
      }
      const bounds = withMargin({ south, west, north: south + 1, east: west + 1 });
      if (lat >= bounds.south && lat < bounds.north && lng >= bounds.west && lng < bounds.east) {
        cells.push(area(south, west));
      }
    }
  }
  return cells;
};

// Collects the features into cells: `add(line)` for each GeoJSONSeq line,
// then `result()` → Map of area → { chargers, places }.
const cellCollector = () => {
  const cells = new Map(regionCells().map((key) => [key, { chargers: [], places: [] }]));
  const add = (line) => {
    // GeoJSONSeq lines may start with the RS character (RFC 8142).
    const text = (line.startsWith("\u001e") ? line.slice(1) : line).trim();
    if (!text) {
      return;
    }
    const feature = JSON.parse(text);
    const point = center(feature.geometry);
    if (!point) {
      return;
    }
    const tags = tagsOf(feature.properties);
    if (tags.amenity === "charging_station") {
      const cell = cells.get(area(Math.floor(point.lat), Math.floor(point.lon)));
      const element = cell && toElement(feature, tags, point);
      if (element) {
        cell.chargers.push(element);
      }
    }
    const place = { lat: round(point.lat), lng: round(point.lon) };
    for (const bit of placeBits(tags)) {
      for (const key of placeCells(place)) {
        cells.get(key).places.push({ bit, ...place });
      }
    }
  };
  return { add, result: () => cells };
};

// The files to write: [{ key, data }], the manifest last.
const cellFiles = (cells, timestamp) => {
  const metadata = { license: LICENSE, attribution: ATTRIBUTION, timestamp };
  const files = [...cells].map(([key, { chargers, places }]) => ({
    key: cellKey(key),
    data: { ...metadata, chargers, places },
  }));
  const counts = Object.fromEntries(
    [...cells].map(([key, { chargers, places }]) => [
      key,
      { chargers: chargers.length, places: places.length },
    ])
  );
  files.push({ key: MANIFEST_KEY, data: { ...metadata, cells: [...cells.keys()], counts } });
  return files;
};

// The lines of a stream of text chunks, split only at "\n". Not readline: it
// also splits at U+2028 and U+2029, which JSON strings (e.g. an OSM tag) may
// contain as they are.
const splitLines = async function* (chunks) {
  let rest = "";
  for await (const chunk of chunks) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    yield* lines;
  }
  if (rest) {
    yield rest;
  }
};

const main = async () => {
  const { values } = parseArgs({
    options: {
      in: { type: "string" },
      out: { type: "string" },
      timestamp: { type: "string" },
    },
  });
  if (!values.in || !values.out || !Number.isFinite(Date.parse(values.timestamp ?? ""))) {
    console.error(
      "Usage: bun scripts/osm-cells.js --in <file.geojsonseq> --out <directory> --timestamp <ISO time>"
    );
    process.exit(1);
  }
  const collector = cellCollector();
  // With an encoding, a character split between two chunks stays whole.
  for await (const line of splitLines(createReadStream(values.in, "utf8"))) {
    collector.add(line);
  }
  const files = cellFiles(collector.result(), values.timestamp);
  await mkdir(join(values.out, "cells"), { recursive: true });
  for (const { key, data } of files) {
    await writeFile(join(values.out, key), JSON.stringify(data));
  }
  const { counts } = files.at(-1).data;
  const total = (field) => Object.values(counts).reduce((sum, count) => sum + count[field], 0);
  console.log(
    `OSM cells: ${files.length - 1} cells, ${total("chargers")} chargers, ${total("places")} places`
  );
};

if (import.meta.main) {
  await main();
}

export { cellCollector, cellFiles, center, featureId, placeCells, splitLines };
