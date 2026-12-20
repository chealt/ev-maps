// Imports charging stations from OpenStreetMap, one 1°×1° grid cell per job,
// across Eastern Europe, from the per-cell files a GitHub Actions workflow
// builds from Geofabrik extracts into the OSM R2 bucket (or through the
// Overpass API while the bucket isn't bound). OpenStreetMap data is
// © OpenStreetMap contributors, licensed under the ODbL.

import { fetchOverpass } from "./overpass.js";
import { iso1A2Code } from "@rapideditor/country-coder";
import { deleteUnseen, upsertChargers } from "../db.js";

const SOURCE = "osm";
const LICENSE = "ODbL 1.0, © OpenStreetMap contributors";
// Eastern Europe: from the Adriatic and the Baltic to Ukraine.
const REGION = { south: 39, north: 60, west: 12, east: 41 };

const CONNECTOR_NAMES = {
  type1: "Type 1 (J1772)",
  type1_combo: "CCS (Type 1)",
  type2: "Type 2",
  type2_cable: "Type 2 (tethered)",
  type2_combo: "CCS (Type 2)",
  chademo: "CHAdeMO",
  tesla_supercharger: "Tesla Supercharger",
  tesla_destination: "Tesla Destination",
  nacs: "NACS",
  schuko: "Schuko",
  cee_blue: "CEE (blue)",
  cee_red_16a: "CEE (red, 16 A)",
  cee_red_32a: "CEE (red, 32 A)",
  gb_t_dc: "GB/T DC",
};

// "150 kW", "22kW", "22" (kW), "3.7 kW"
const parseKw = (value) => {
  const match = /([\d.]+)\s*(kw|w)?/i.exec(value ?? "");
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return match[2]?.toLowerCase() === "w" ? number / 1000 : number;
};

const toConnectors = (tags) =>
  Object.keys(tags)
    .map((key) => /^socket:([a-z0-9_]+)$/.exec(key)?.[1])
    .filter((socket) => socket && tags[`socket:${socket}`] !== "no")
    .map((socket) => ({
      type: CONNECTOR_NAMES[socket] ?? socket.replaceAll("_", " "),
      powerKw: parseKw(tags[`socket:${socket}:output`]),
      quantity: Number.parseInt(tags[`socket:${socket}`], 10) || null,
    }));

const toCharger = (element) => {
  const tags = element.tags ?? {};
  const connectors = toConnectors(tags);
  const powers = connectors.map((connector) => connector.powerKw).filter(Number.isFinite);
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
  const lat = element.lat ?? element.center?.lat;
  const lng = element.lon ?? element.center?.lon;
  return {
    source: SOURCE,
    sourceId: `${element.type}/${element.id}`,
    // Few chargers are tagged with a country, so it comes from the location.
    country: Number.isFinite(lat) && Number.isFinite(lng) ? iso1A2Code([lng, lat]) : null,
    name: tags.name ?? tags.brand ?? tags.operator ?? tags.network,
    lat,
    lng,
    address: [street, tags["addr:city"], tags["addr:postcode"]].filter(Boolean).join(", "),
    operator: tags.operator ?? tags.network,
    usageType: tags.access,
    usageCost: tags.charge ?? (tags.fee === "no" ? "Free" : undefined),
    status: undefined,
    numberOfPoints: Number.parseInt(tags.capacity, 10) || null,
    maxPowerKw: powers.length ? Math.max(...powers) : null,
    connectors,
    license: LICENSE,
  };
};

const cellBounds = (area) => {
  const [south, west] = area.split(",").map(Number);
  return { south, west, north: south + 1, east: west + 1 };
};

const query = ({ south, west, north, east }) =>
  `[out:json][timeout:60];nwr["amenity"="charging_station"](${south},${west},${north},${east});out center tags;`;

// The bucket's files: `manifest.json` ({ timestamp: the OSM data's time,
// cells, counts }) and one `cells/<south>,<west>.json` per cell
// ({ chargers: Overpass-like elements, places }).
const MANIFEST_KEY = "manifest.json";
const cellKey = (area) => `cells/${area}.json`;

const readJson = async (bucket, key) => {
  const object = await bucket.get(key);
  // A missing file is an error, not an empty cell: an empty answer would
  // delete the cell's chargers.
  if (!object) {
    throw new Error(`OSM file missing: ${key}`);
  }
  return object.json();
};

// The OSM data's time, in ms: an ISO timestamp or a number.
const dataTime = (manifest) => {
  const time =
    typeof manifest.timestamp === "number" ? manifest.timestamp : Date.parse(manifest.timestamp);
  if (!Number.isFinite(time)) {
    throw new Error(`OSM manifest has no timestamp: ${manifest.timestamp}`);
  }
  return time;
};

// The cell's elements from the bucket, or null when its data is older than
// the cell's last import (nothing new to import).
const readElements = async (bucket, job) => {
  const time = dataTime(await readJson(bucket, MANIFEST_KEY));
  if (job.finished_at && time < job.finished_at) {
    return null;
  }
  const cell = await readJson(bucket, cellKey(job.area));
  if (!Array.isArray(cell.chargers)) {
    throw new Error(`OSM file has no chargers: ${cellKey(job.area)}`);
  }
  return cell.chargers;
};

// The cell's elements: from the OSM bucket when it's bound, otherwise from
// the first Overpass instance that answers.
const fetchElements = (env, job, bounds) =>
  env.OSM ? readElements(env.OSM, job) : fetchOverpass(query(bounds));

const hasLocation = (charger) => Number.isFinite(charger.lat) && Number.isFinite(charger.lng);

// One job per 1°×1° cell of the region; the area is "south,west".
const listJobs = async () => {
  const jobs = [];
  for (let south = REGION.south; south < REGION.north; south++) {
    for (let west = REGION.west; west < REGION.east; west++) {
      jobs.push({ source: SOURCE, area: `${south},${west}`, priority: 1 });
    }
  }
  return jobs;
};

// Imports a whole cell in one step.
const runStep = async (env, job) => {
  const bounds = cellBounds(job.area);
  const elements = await fetchElements(env, job, bounds);
  if (!elements) {
    console.log(`Import: ${SOURCE} ${job.area} skipped, no newer OSM data`);
    return { done: true };
  }
  const chargers = elements.map(toCharger).filter(hasLocation);
  await upsertChargers(env.DB, chargers, job.started_at);
  await deleteUnseen(env.DB, {
    source: SOURCE,
    where: "lat >= ? AND lat < ? AND lng >= ? AND lng < ?",
    params: [bounds.south, bounds.north, bounds.west, bounds.east],
    seenBefore: job.started_at,
  });
  return { done: true };
};

export {
  cellKey,
  dataTime,
  fetchOverpass,
  LICENSE,
  listJobs,
  MANIFEST_KEY,
  readJson,
  REGION,
  runStep,
  SOURCE,
};
