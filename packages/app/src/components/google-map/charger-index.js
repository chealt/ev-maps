// The chargers' filtering and clustering, without the DOM: run in a Web
// Worker (./charger-worker.js), so building and querying the cluster index
// makes no long task on the main thread, or in the page itself where there
// are no module workers (./charger-index-client.js).
//
// It keeps the loaded chargers and the index of the ones that match the
// filters, and answers with charger IDs, which the page maps back to its own
// copies of the chargers.

import Supercluster from "supercluster";
import { pricinessAmong } from "../../lib/priciness.js";

const CLUSTER_RADIUS = 60;
const CLUSTER_MAX_ZOOM = 16;
// Supercluster's tile extent; with the radius, how close pins cluster.
const CLUSTER_EXTENT = 256;

// A charger's operator as the operator filter knows it; "" is unknown.
const operatorOf = (charger) => charger.operator?.trim() ?? "";

// How many of the chargers each operator has, sorted alphabetically by name,
// with the unknown operator last. The `kept` operators are listed even without
// chargers, e.g. ones turned off, so they can be turned back on; only the
// `available` chargers (those the other filters leave) are counted.
const countOperators = (chargers, kept, available = chargers) => {
  const counts = new Map([...kept, ...chargers.map(operatorOf)].map((operator) => [operator, 0]));
  for (const charger of available) {
    const operator = operatorOf(charger);
    counts.set(operator, counts.get(operator) + 1);
  }
  return [...counts].sort(
    ([nameA], [nameB]) => (nameA === "") - (nameB === "") || nameA.localeCompare(nameB)
  );
};

// With no connector type active, every charger matches; otherwise it needs a
// connector of one of the active types.
const matchesConnectors = (charger, types) =>
  types.size === 0 || charger.connectors.some((connector) => types.has(connector.type));

// With no range active, every charger matches, including those without power
// data; otherwise its fastest connector must be in one of the active ranges.
const matchesPower = (charger, ranges) => {
  if (!ranges.length) {
    return true;
  }
  const power = charger.maxPowerKw;
  return power != null && ranges.some((range) => power >= range.minKw && power < range.maxKw);
};

const toFeature = (charger) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [charger.location.lng, charger.location.lat] },
  properties: { chargerId: charger.id },
});

// A feature as the page draws it: a cluster with its count, or a charger's ID.
const toResult = ({ geometry, properties }) =>
  properties.cluster
    ? {
        coordinates: geometry.coordinates,
        clusterId: properties.cluster_id,
        count: properties.point_count,
      }
    : { coordinates: geometry.coordinates, chargerId: properties.chargerId };

class ChargerIndex {
  chargers = [];
  index = null;

  setChargers(chargers) {
    this.chargers = chargers;
    this.index = null;
    this.priceLevels = null;
  }

  // Each charger's price level among the loaded chargers (1–3, as its
  // details show it), or none without a comparable per-kWh price: worked out
  // the first time the price filter is on, once for these chargers.
  priceLevelOf(charger) {
    if (!this.priceLevels) {
      const of = pricinessAmong(this.chargers);
      this.priceLevels = new Map(this.chargers.map((each) => [each.id, of(each)?.level ?? null]));
    }
    return this.priceLevels.get(charger.id);
  }

  // Indexes the chargers matching the filters and returns their IDs, and
  // those of the chargers every filter but the operators' leaves (for the
  // operator list): { matching, available }. Filters:
  // { ranges: [{ minKw, maxKw }], connectorTypes: [], excludedOperators: [],
  //   favoriteIds: [] or null for any, unavailableIds: [] to hide (the live
  //   statuses are the page's), amenities: [], priceLevels: [1, 2, 3]: with
  //   none, every charger; with some, only those at them }.
  filter({
    ranges,
    connectorTypes,
    excludedOperators,
    favoriteIds,
    unavailableIds,
    amenities,
    priceLevels = [],
  }) {
    const types = new Set(connectorTypes);
    const excluded = new Set(excludedOperators);
    const favorites = favoriteIds ? new Set(favoriteIds) : null;
    const unavailable = new Set(unavailableIds ?? []);
    const available = this.chargers.filter(
      (charger) =>
        matchesPower(charger, ranges) &&
        matchesConnectors(charger, types) &&
        (!favorites || favorites.has(charger.id)) &&
        !unavailable.has(charger.id) &&
        amenities.every((amenity) => charger.amenities?.includes(amenity)) &&
        (priceLevels.length === 0 || priceLevels.includes(this.priceLevelOf(charger)))
    );
    const matching = available.filter((charger) => !excluded.has(operatorOf(charger)));
    this.index = new Supercluster({
      radius: CLUSTER_RADIUS,
      extent: CLUSTER_EXTENT,
      maxZoom: CLUSTER_MAX_ZOOM,
    }).load(matching.map(toFeature));
    const ids = (chargers) => chargers.map((charger) => charger.id);
    return { matching: ids(matching), available: ids(available) };
  }

  // The clusters and chargers to draw in a box ([west, south, east, north]).
  clusters(box, zoom) {
    return (this.index?.getClusters(box, zoom) ?? []).map(toResult);
  }

  expansionZoom(clusterId) {
    return this.index?.getClusterExpansionZoom(clusterId) ?? CLUSTER_MAX_ZOOM + 1;
  }

  // Whether any charger of the cluster is one of these IDs.
  clusterHas(clusterId, chargerIds) {
    const ids = new Set(chargerIds);
    try {
      return this.index
        .getLeaves(clusterId, Infinity)
        .some(({ properties }) => ids.has(properties.chargerId));
    } catch {
      // A cluster of an index replaced since.
      return false;
    }
  }

  // The lowest zoom from `fromZoom` at which the charger has its own pin
  // instead of being part of a cluster.
  unclusteredZoom({ id, location }, fromZoom) {
    const { lat, lng } = location;
    const around = [lng - 1e-6, lat - 1e-6, lng + 1e-6, lat + 1e-6];
    for (let zoom = fromZoom; zoom <= CLUSTER_MAX_ZOOM; zoom++) {
      const features = this.index?.getClusters(around, zoom) ?? [];
      if (features.some(({ properties }) => !properties.cluster && properties.chargerId === id)) {
        return zoom;
      }
    }
    return CLUSTER_MAX_ZOOM + 1;
  }
}

export { ChargerIndex, countOperators, operatorOf };
