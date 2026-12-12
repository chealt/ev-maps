// The Overpass API (OpenStreetMap's query service), through public mirrors:
// the chargers (openstreetmap.js) and the places next to them (amenities.js).

import { overpassClient } from "./overpass-client.js";

// Public Overpass instances that allow an app's use and have the whole
// planet (#578): VK Maps' frontends. VK Maps answers on maps.mail.ru while
// maps.vk.com times out (#575), so both frontends are kept: one frontend's
// outage must not fail every import. overpass-api.de's usage policy rules
// out apps that only show OSM data, and it has banned ours.
// overpass.private.coffee is left out while its database is missing: it
// answers every query with a runtime error page (#606). Add it back once
// it returns data again.
const OVERPASS_URLS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://maps.vk.com/osm/tools/overpass/api/interpreter",
];

// Overpass queries time out on the server (60 s for chargers, 120 s for the
// places next to them: a big city's cell took 40 s); an overloaded instance
// may never answer, which would block the whole import run.
const REQUEST_TIMEOUT_MS = 150 * 1000;

const fetchOverpass = overpassClient({ urls: OVERPASS_URLS, timeoutMs: REQUEST_TIMEOUT_MS });

export { fetchOverpass, OVERPASS_URLS };
