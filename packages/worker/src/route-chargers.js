// POST /api/chargers/route: the chargers within a corridor around a route,
// in order along it. The body is { path: [[lat, lng], ...], corridorKm }; the
// page sends the route Google planned, thinned to MAX_POINTS.

import { chargersInEachBounds, toClientCharger } from "./db.js";
import { mergeDuplicates } from "./duplicates.js";
import { CHUNK_METERS, cumulativeMeters, nearestOnRoute, routeChunks } from "./route.js";
import { countEvent } from "./admin-area.js";

const MAX_POINTS = 5000;
const DEFAULT_CORRIDOR_KM = 5;
const MIN_CORRIDOR_KM = 1;
const MAX_CORRIDOR_KM = 10;
// A route can be at most this long: its chunks are about CHUNK_METERS each,
// and the route API processes them in batches and queries, so an arbitrarily
// long or winding route would otherwise turn one request into thousands of
// D1 queries and rows.
const MAX_ROUTE_KM = 5000;
const MAX_ROUTE_METERS = MAX_ROUTE_KM * 1000;
const MAX_CHUNKS = Math.ceil(MAX_ROUTE_METERS / CHUNK_METERS) + 1;
// Per chunk of the route, and in all; beyond these the answer says it's full.
const MAX_CHARGERS_PER_CHUNK = 2000;
const MAX_CHARGERS = 5000;
// Chunks fetched per D1 round trip, and the number of rows read before
// stopping: the answer is full at MAX_CHARGERS anyway, so reading more of the
// route can't add anything useful and would let a route fetch huge results.
const CHUNK_BATCH_SIZE = 4;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const isLatLng = (point) =>
  Array.isArray(point) &&
  point.length === 2 &&
  Number.isFinite(point[0]) &&
  Number.isFinite(point[1]) &&
  Math.abs(point[0]) <= 90 &&
  Math.abs(point[1]) <= 180;

// The route and corridor from the request body, or an error message.
const parseRouteRequest = (body) => {
  const path = body?.path;
  if (!Array.isArray(path) || path.length < 2 || path.length > MAX_POINTS) {
    return { error: `path must have 2 to ${MAX_POINTS} points` };
  }
  if (!path.every(isLatLng)) {
    return { error: "path must be [lat, lng] pairs" };
  }
  const corridorKm = body.corridorKm ?? DEFAULT_CORRIDOR_KM;
  if (
    !Number.isFinite(corridorKm) ||
    corridorKm < MIN_CORRIDOR_KM ||
    corridorKm > MAX_CORRIDOR_KM
  ) {
    return { error: `corridorKm must be ${MIN_CORRIDOR_KM} to ${MAX_CORRIDOR_KM}` };
  }
  const points = path.map(([lat, lng]) => ({ lat, lng }));
  const routeMeters = cumulativeMeters(points).at(-1) ?? 0;
  if (routeMeters > MAX_ROUTE_METERS) {
    return { error: `path must be at most ${MAX_ROUTE_KM} km long` };
  }
  return { path: points, corridorMeters: corridorKm * 1000 };
};

const chargersAlongRoute = async (db, { path, corridorMeters }) => {
  const cumulative = cumulativeMeters(path);
  const routeMeters = cumulative.at(-1) ?? 0;
  const allChunks = routeChunks(path, corridorMeters, cumulative);
  // Defensive for direct callers: the route API already refuses longer paths.
  const chunks = allChunks.slice(0, MAX_CHUNKS);
  let full = allChunks.length > chunks.length;
  // Neighboring chunks' boxes overlap, so a charger can come back twice.
  const rowsById = new Map();
  for (let start = 0; start < chunks.length; start += CHUNK_BATCH_SIZE) {
    const batch = chunks.slice(start, start + CHUNK_BATCH_SIZE);
    const results = await chargersInEachBounds(
      db,
      batch.map((chunk) => chunk.bounds),
      MAX_CHARGERS_PER_CHUNK
    );
    for (const result of results) {
      if (result.full) {
        full = true;
      }
      for (const row of result.rows) {
        if (!rowsById.has(row.rid)) {
          rowsById.set(row.rid, row);
        }
      }
    }
    if (rowsById.size >= MAX_CHARGERS) {
      // Any remaining chunks can only add to a full answer.
      full = true;
      break;
    }
  }
  const along = [];
  for (const row of rowsById.values()) {
    const { fromRoute, along: fromStart } = nearestOnRoute(
      path,
      cumulative,
      { lat: row.lat, lng: row.lng },
      chunks
    );
    if (fromRoute <= corridorMeters) {
      along.push({
        ...toClientCharger(row),
        route: {
          distanceFromStartMeters: Math.round(fromStart),
          // Along the route to its end, as the start's is measured.
          distanceToEndMeters: Math.round(Math.max(0, routeMeters - fromStart)),
          distanceFromRouteMeters: Math.round(fromRoute),
        },
      });
    }
  }
  const sorted = mergeDuplicates(along).sort(
    (a, b) => a.route.distanceFromStartMeters - b.route.distanceFromStartMeters
  );
  return {
    chargers: sorted.slice(0, MAX_CHARGERS),
    full: sorted.length > MAX_CHARGERS || full,
  };
};

const routeChargersResponse = async (request, env) => {
  const body = await request.json().catch(() => null);
  const parsed = parseRouteRequest(body);
  if (parsed.error) {
    return json({ error: parsed.error }, 400);
  }
  return json(await chargersAlongRoute(env.DB, parsed));
};

const routes = [
  {
    name: "route",
    limiter: "ROUTE_LIMITER",
    signedIn: true,
    matches: (request, url) => request.method === "POST" && url.pathname === "/api/chargers/route",
    handle: async ({ request, env, context }) => {
      const response = await routeChargersResponse(request, env);
      if (response.ok) {
        context.waitUntil(countEvent(env, "route_planned"));
      }
      return response;
    },
  },
];

export {
  MAX_CHARGERS,
  MAX_CHARGERS_PER_CHUNK,
  MAX_CORRIDOR_KM,
  MAX_ROUTE_KM,
  MIN_CORRIDOR_KM,
  chargersAlongRoute,
  routeChargersResponse,
  routes,
};
