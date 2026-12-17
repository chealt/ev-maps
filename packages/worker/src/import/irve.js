// Imports France's national register of charging points, IRVE
// (Infrastructures de Recharge pour Véhicules Électriques), consolidated by
// transport.data.gouv.fr: one CSV row per charging point (point de charge),
// grouped into stations (one charger each). The file is over 100 MB, so it's
// parsed as it downloads, and imported in PASSES steps: each keeps only a
// share of the stations, as a station's rows are spread through the file and
// all of them wouldn't fit a Worker's memory. Open data, Licence Ouverte 2.0
// (attribution).
// https://transport.data.gouv.fr/datasets/base-nationale-des-irve-infrastructures-de-recharge-pour-vehicules-electriques

import { csvRows } from "../csv.js";
import { hourOf, recordPrices, recordSchedules } from "../charger-prices.js";
import { deleteUnseen, upsertChargers } from "../db.js";
import { partOf } from "../partitions.js";
import { saveSourceMetadata } from "../source-metadata.js";

const SOURCE = "irve";
const LICENSE = "Licence Ouverte 2.0, transport.data.gouv.fr (IRVE)";
const STATIC_URL =
  "https://proxy.transport.data.gouv.fr/resource/consolidation-transport-irve-statique";
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
// The government proxy answers 503 for a moment while it refreshes its data:
// ask again once before failing the import or status refresh.
const RETRY_DELAY_MS = 2000;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
// Which charging point belongs to which station, for the status refreshes:
// one key per pass, "point-stations-0" and so on.
const POINT_STATIONS_KEY = "point-stations";
const PASSES = 4;
// Long tariff descriptions are cut, as the details panel shows one line.
const MAX_COST_LENGTH = 160;
// AC connectors can't charge faster than this; a point's power above it is
// its DC connectors'.
const MAX_AC_KW = 43;
// The point's connector flags, as our connector IDs; DC ones first.
const CONNECTOR_FLAGS = [
  { flag: "prise_type_combo_ccs", type: "ccs2", dc: true },
  { flag: "prise_type_chademo", type: "chademo", dc: true },
  { flag: "prise_type_2", type: "type2-socket", tethered: "type2-tethered" },
  { flag: "prise_type_ef", type: "schuko" },
  { flag: "prise_type_autre", type: "unknown" },
];

// A per-kWh price in the tariff text: "0.59 €/kWh", "0,35€ TTC / kWh",
// "0.30916667€ par kwh de charge", in cents ("59 cts/kWh"), or with no "/"
// after a currency ("0,42€KWH HT"); "e" is € too ("0.40 e/kwh"). Groups: the number, its currency, its
// cents unit, and the "per".
const PRICE_PER_KWH =
  /(\d+(?:[.,]\d+)?)\s*(?:(€|eur(?:os?)?\b|e(?=\s*\/))|(cents?\b|cts?\b|c\b))?\s*(?:\b(?:TTC|HT)\b\s*)?(\/|\bpar\b|\bper\b)?\s*kwh/gi;
// A tariff that's only a number, read as euros per kWh: "0,22", "0.39 €".
const BARE_PRICE = /^\s*(\d+[.,]\d+)\s*€?\s*$/;
// Some operators give their tariff as JSON: {"energyPrice":0.39, …}.
const ENERGY_PRICE = /"energyPrice"\s*:\s*(\d+(?:\.\d+)?)/g;
// A per-kWh price above this many euros is a misreading (e.g. "50 kWh").
const MAX_PRICE = 2;

// A time-of-use tariff's per-kWh prices, generated as "entre 08:00 et
// 20:00 : 0.30916667€ par kwh de charge, …" or "par défaut : 0.4667€ par
// kwh de charge" (all day). Idle and per-hour fees aren't per kWh.
const SCHEDULE_PRICE =
  /(?:entre (\d{1,2}):(\d{2}) et (\d{1,2}):(\d{2})|par d[ée]faut)\s*:\s*(\d+(?:[.,]\d+)?)\s*€\s*par kwh/gi;

const listJobs = () => Promise.resolve([{ source: SOURCE, area: "FR", priority: 0 }]);

const isTrue = (value) => value?.toLowerCase() === "true";

// Watts by mistake in some files: 22000 means 22 kW.
const kilowatts = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return null;
  }
  return number > 1000 ? number / 1000 : number;
};

// [lng, lat] as text, or the consolidation's own columns.
const locationOf = (row) => {
  const lat = Number(row.consolidated_latitude);
  const lng = Number(row.consolidated_longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) {
    return { lat, lng };
  }
  const match = /\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/.exec(row.coordonneesXY ?? "");
  return match ? { lat: Number(match[2]), lng: Number(match[1]) } : null;
};

const numberOf = (text) => Number(text.replace(",", "."));

// The per-kWh prices of a PRICE_PER_KWH match, in euros: none when it
// says neither a currency nor "per" ("22 kWh"). Cents are hundredths,
// unless the number is already below one ("0,35cts/KWh" is 0.35 €).
const perKwhOf = ([, number, currency, cents, per]) => {
  if (!currency && !cents && !per) {
    return [];
  }
  const value = numberOf(number);
  return [cents && value >= 1 ? value / 100 : value];
};

// The cheapest per-kWh price in a tariff text, in euros, or null.
const tariffPrice = (text) => {
  const value = text ?? "";
  const bare = BARE_PRICE.exec(value);
  const prices = [
    ...[...value.matchAll(PRICE_PER_KWH)].flatMap(perKwhOf),
    ...[...value.matchAll(ENERGY_PRICE)].map((match) => Number(match[1])),
    ...(bare ? [numberOf(bare[1])] : []),
  ].filter((price) => Number.isFinite(price) && price > 0 && price <= MAX_PRICE);
  return prices.length ? Math.round(Math.min(...prices) * 10000) / 10000 : null;
};

// A time-of-use tariff's price per hour of the day (0-23; an hour takes
// the range its start is in), or null when the text isn't one, leaves
// hours out, or has the same price all day.
const tariffSchedule = (text) => {
  const hours = Array.from({ length: 24 }, () => null);
  let ranges = 0;
  const matches = [...(text ?? "").matchAll(SCHEDULE_PRICE)];
  // The default first, so the ranges override it.
  matches.sort((a, b) => Number(a[1] !== undefined) - Number(b[1] !== undefined));
  for (const [, fromHour, fromMinute, toHour, toMinute, number] of matches) {
    const price = Math.round(Number(number.replace(",", ".")) * 10000) / 10000;
    if (!Number.isFinite(price)) {
      return null;
    }
    if (fromHour === undefined) {
      hours.fill(price);
      continue;
    }
    ranges++;
    const from = Number(fromHour) * 60 + Number(fromMinute);
    const to = Number(toHour) * 60 + Number(toMinute);
    for (let hour = 0; hour < 24; hour++) {
      const start = hour * 60;
      const inRange = from < to ? start >= from && start < to : start >= from || start < to;
      if (inRange) {
        hours[hour] = price;
      }
    }
  }
  if (!ranges || hours.includes(null) || new Set(hours).size === 1) {
    return null;
  }
  return hours;
};

// The point's connectors: its power goes to the DC ones, and to an AC one
// only if the point has no DC connector and the power fits AC.
const pointConnectors = (row) => {
  const powerKw = kilowatts(row.puissance_nominale);
  const present = CONNECTOR_FLAGS.filter(({ flag }) => isTrue(row[flag]));
  const hasDc = present.some(({ dc }) => dc);
  return present.map(({ type, dc, tethered }) => ({
    type: tethered && isTrue(row.cable_t2_attache) ? tethered : type,
    powerKw: dc || (!hasDc && powerKw && powerKw <= MAX_AC_KW) ? powerKw : null,
  }));
};

const addConnectors = (connectors, row) => {
  for (const { type, powerKw } of pointConnectors(row)) {
    const same = connectors.find((other) => other.type === type && other.powerKw === powerKw);
    if (same) {
      same.quantity++;
    } else {
      connectors.push({ type, powerKw, quantity: 1 });
    }
  }
};

// Groups the rows (charging points) into chargers, one per station, and maps
// each point to its station, with the stations' per-kWh prices as
// { "irve:FRS1": 0.59 }, and their time-of-use schedules; only the stations of pass `pass`, if given.
const toChargers = async (rows, { pass, passes = PASSES } = {}) => {
  const stations = new Map();
  const pointStations = {};
  const prices = {};
  const schedules = {};
  for await (const row of rows) {
    const id = row.id_station_itinerance;
    if (!id || (pass !== undefined && partOf(id) % passes !== pass)) {
      continue;
    }
    const location = locationOf(row);
    if (!location) {
      continue;
    }
    let station = stations.get(id);
    if (!station) {
      station = {
        source: SOURCE,
        sourceId: id,
        country: "FR",
        name: row.nom_station?.trim() || null,
        lat: location.lat,
        lng: location.lng,
        address: row.adresse_station?.trim() || null,
        operator: row.nom_enseigne?.trim() || row.nom_operateur?.trim() || null,
        usageType: row.condition_acces || null,
        usageCost: isTrue(row.gratuit)
          ? "Free"
          : row.tarification?.trim().slice(0, MAX_COST_LENGTH) || null,
        status: null,
        numberOfPoints: 0,
        maxPowerKw: null,
        connectors: [],
        license: LICENSE,
      };
      stations.set(id, station);
    }
    const price = isTrue(row.gratuit) ? null : tariffPrice(row.tarification);
    if (price !== null) {
      const key = `${SOURCE}:${id}`;
      prices[key] = Math.min(prices[key] ?? Infinity, price);
      // A station's first point with a schedule gives it.
      const schedule = schedules[key] ? null : tariffSchedule(row.tarification);
      if (schedule) {
        schedules[key] = schedule;
      }
    }
    station.numberOfPoints++;
    const powerKw = kilowatts(row.puissance_nominale);
    if (powerKw && powerKw > (station.maxPowerKw ?? 0)) {
      station.maxPowerKw = powerKw;
    }
    addConnectors(station.connectors, row);
    if (row.id_pdc_itinerance) {
      pointStations[row.id_pdc_itinerance] = id;
    }
  }
  return { chargers: [...stations.values()], pointStations, prices, schedules };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `fetchImpl` and `sleep` are for tests.
const downloadCsv = async (url, { fetchImpl = fetch, sleep = wait } = {}) => {
  const request = () => fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  let response = await request();
  if (RETRY_STATUSES.has(response.status)) {
    await sleep(RETRY_DELAY_MS);
    response = await request();
  }
  if (!response.ok) {
    throw new Error(`IRVE ${url}: ${response.status}`);
  }
  return csvRows(response.body.pipeThrough(new TextDecoderStream()));
};

// One pass per step; the cursor is the next pass. Chargers no longer listed
// are removed after the last one. Each pass records its stations' prices
// (only changes) at the hour the import started.
const runStep = async (env, job) => {
  const pass = Number(job.cursor ?? 0);
  const { chargers, pointStations, prices, schedules } = await toChargers(
    await downloadCsv(STATIC_URL),
    {
      pass,
    }
  );
  await upsertChargers(env.DB, chargers, job.started_at);
  const hour = hourOf(job.started_at);
  const inScope = (chargerId) => partOf(chargerId.slice(SOURCE.length + 1)) % PASSES === pass;
  const changes = await recordPrices(env.DB, SOURCE, prices, hour, { inScope });
  await recordSchedules(env.DB, SOURCE, schedules, hour, { inScope });
  console.log(`Prices: irve pass ${pass} ${changes} changes`);
  await saveSourceMetadata(env.DB, SOURCE, `${POINT_STATIONS_KEY}-${pass}`, pointStations);
  if (pass < PASSES - 1) {
    return { done: false, cursor: String(pass + 1) };
  }
  await deleteUnseen(env.DB, {
    source: SOURCE,
    where: "country = ?",
    params: ["FR"],
    seenBefore: job.started_at,
  });
  return { done: true };
};

export {
  PASSES,
  POINT_STATIONS_KEY,
  RETRY_DELAY_MS,
  SOURCE,
  downloadCsv,
  listJobs,
  runStep,
  tariffPrice,
  tariffSchedule,
  toChargers,
};
