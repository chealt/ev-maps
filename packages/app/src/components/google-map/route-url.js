// A route as a shareable link: the ends and the corridor in the URL's query,
// so opening it plans the same route again (GoogleMap reads it on load).

// The saved shape of a route's end ({ label, placeId } or { label, location }).
const endParams = (prefix, { label, placeId, location }) => {
  const params = new URLSearchParams();
  params.set(`${prefix}`, label);
  if (placeId) {
    params.set(`${prefix}Place`, placeId);
  } else if (location) {
    params.set(`${prefix}Lat`, location.lat.toFixed(5));
    params.set(`${prefix}Lng`, location.lng.toFixed(5));
  }
  return params;
};

// The URL sharing `route` ({ origin, destination, corridorKm }): the page's
// with its query describing the route, e.g.
// "/en/hu/?from=Buda&fromLat=..&fromLng=..&to=Vie&toPlace=..&corridorKm=5".
const routeUrl = ({ origin, destination, corridorKm }, location = window.location) => {
  const params = new URLSearchParams([
    ...endParams("from", origin),
    ...endParams("to", destination),
  ]);
  params.set("corridorKm", String(corridorKm));
  return `${location.origin}${location.pathname}?${params}${location.hash}`;
};

// The route a shared URL describes, or null without one: the same shape
// showRoute takes (with the corridor and the ends' labels and places).
const routeFromUrl = (query = new URLSearchParams(window.location.search)) => {
  const end = (prefix) => {
    const label = query.get(prefix);
    if (!label) {
      return null;
    }
    const placeId = query.get(`${prefix}Place`);
    if (placeId) {
      return { label, placeId };
    }
    const lat = query.get(`${prefix}Lat`);
    const lng = query.get(`${prefix}Lng`);
    if (lat === null || lng === null) {
      return null;
    }
    const location = { lat: Number(lat), lng: Number(lng) };
    return Number.isFinite(location.lat) && Number.isFinite(location.lng)
      ? { label, location }
      : null;
  };
  const origin = end("from");
  const destination = end("to");
  if (!origin || !destination) {
    return null;
  }
  const corridor = query.get("corridorKm");
  const corridorKm = corridor === null ? NaN : Number(corridor);
  return { origin, destination, corridorKm: Number.isFinite(corridorKm) ? corridorKm : undefined };
};

export { routeFromUrl, routeUrl };
