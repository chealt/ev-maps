// A charger as a link (#590): its ID and location in the map page's query,
// e.g. "/en/?charger=ocm:123&lat=47.49791&lng=19.04023", so opening it
// centers the map there and shows the charger's details (GoogleMap reads it
// on load). The admin's charger page links to the map this way
// (packages/admin components/charger-page.js).

// The charger a link describes ({ id, location }), or null without one.
const chargerFromUrl = (query = new URLSearchParams(window.location.search)) => {
  const id = query.get("charger");
  const lat = Number(query.get("lat"));
  const lng = Number(query.get("lng"));
  if (
    !id ||
    !query.has("lat") ||
    !query.has("lng") ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return null;
  }
  return { id, location: { lat, lng } };
};

export { chargerFromUrl };
