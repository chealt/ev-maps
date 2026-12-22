import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";

// The account's settings, in memory: the list logic doesn't call the Worker.
// A page's document only takes the change notices the module announces.
const NOW = Date.UTC(2026, 10, 24, 12);
const saves = [];
let settings = null;
mock.module("../../lib/account-settings.js", () => ({
  fetchAccountSettings: async () => settings,
  saveAccountSettings: async (sections) => {
    saves.push(sections);
    return true;
  },
}));

const realDocument = globalThis.document;
globalThis.document = { dispatchEvent: () => true };
afterAll(() => {
  mock.restore();
  if (realDocument === undefined) {
    delete globalThis.document;
  } else {
    globalThis.document = realDocument;
  }
});

const {
  endKey,
  forgetRouteHistory,
  isFavoriteRoute,
  readFavoriteRoutes,
  readRouteHistory,
  readSavedPlaces,
  recordRoute,
  removeSavedPlace,
  sameRoute,
  savePlace,
  toggleFavoriteRoute,
  updateSavedPlace,
} = await import("./route-history.js?test");

// The clock is fixed: saved entries say when they were saved.
beforeEach(() => {
  saves.length = 0;
  settings = null;
  forgetRouteHistory();
  setSystemTime(new Date(NOW));
});
afterEach(() => {
  setSystemTime();
});

const route = (from, to, { fromId = from, toId = to, filters = {}, stops } = {}) => ({
  origin: { label: from, placeId: fromId },
  destination: { label: to, placeId: toId },
  filters,
  stops,
  plannedAt: 1,
});

describe("endKey and sameRoute", () => {
  test("keys an end by its place, its charger, or where it is", () => {
    expect(endKey({ label: "Budapest, Hungary", placeId: "budapest" })).toBe("place:budapest");
    expect(endKey({ label: "Downtown", id: "ocm:1" })).toBe("charger:ocm:1");
    expect(
      endKey({ label: "49.99999, 19.04023", location: { lat: 49.99999, lng: 19.04023 } })
    ).toBe("at:49.99999,19.04023");
  });

  test("is the same route whatever its labels, filters or stops' names", () => {
    const shown = route("Buda", "Vie", {
      fromId: "budapest",
      toId: "vienna",
      filters: { connectorTypes: ["ccs"] },
      stops: [{ label: "Győr", placeId: "gyor" }],
    });
    const saved = route("Budapest, Hungary", "Vienna, Austria", {
      fromId: "budapest",
      toId: "vienna",
      stops: [{ label: "Györ", placeId: "gyor" }],
    });
    expect(sameRoute(shown, saved)).toBe(true);

    expect(
      sameRoute(
        shown,
        route("Buda", "Vie", {
          fromId: "budapest",
          toId: "vienna",
          stops: [{ label: "Elsewhere", placeId: "x" }],
        })
      )
    ).toBe(false);
    expect(sameRoute(shown, route("Vie", "Buda", { fromId: "vienna", toId: "budapest" }))).toBe(
      false
    );
  });
});

describe("route history", () => {
  test("puts a planned route at the top, once, keeping the last ten", async () => {
    const older = [route("Vienna, Austria", "Budapest, Hungary"), route("Prague", "Brno")];
    settings = { routeHistory: { routes: older, updatedAt: 1 } };
    const planned = route("Buda", "Vie");

    expect(await recordRoute(planned)).toEqual([planned, ...older]);
    expect(saves.at(-1)).toEqual({
      routeHistory: { routes: [planned, ...older], updatedAt: NOW },
    });

    // The same route again moves up with the filters of this time, not twice.
    const again = route("Buda", "Vie", { filters: { connectorTypes: ["ccs"] } });
    expect(await recordRoute(again)).toEqual([again, ...older]);

    const ten = Array.from({ length: 10 }, (_, index) => route(`From ${index}`, `To ${index}`));
    settings = { routeHistory: { routes: ten, updatedAt: 2 } };
    forgetRouteHistory();
    const newest = route("Newest", "Last");
    const history = await recordRoute(newest);
    expect(history).toHaveLength(10);
    expect(history[0]).toBe(newest);
    expect(history).not.toContain(ten.at(-1));
  });

  test("saves a favorite route at the top, and removes it when it is one", async () => {
    const other = route("Vienna, Austria", "Budapest, Hungary");
    settings = { favoriteRoutes: { routes: [other], updatedAt: 1 } };
    const favorite = route("Buda", "Vie", { fromId: "budapest", toId: "vienna" });

    expect(await readFavoriteRoutes()).toEqual([other]);
    expect(isFavoriteRoute(favorite)).toBe(false);
    expect(await toggleFavoriteRoute(favorite)).toEqual([favorite, other]);
    expect(isFavoriteRoute(favorite)).toBe(true);
    expect(saves.at(-1)).toEqual({
      favoriteRoutes: { routes: [favorite, other], updatedAt: NOW },
    });

    // The same route, saved under another label, is the one to remove.
    expect(
      await toggleFavoriteRoute(
        route("Budapest, Hungary", "Vienna, Austria", {
          fromId: "budapest",
          toId: "vienna",
        })
      )
    ).toEqual([other]);
    expect(saves.at(-1).favoriteRoutes.routes).toEqual([other]);
  });
});

describe("saved places", () => {
  const gym = {
    name: "Gym",
    icon: "star",
    label: "Gym Street 1",
    location: { lat: 47.51, lng: 19.03 },
  };
  const home = {
    name: "Home",
    icon: "home",
    label: "Budapest, Hungary",
    placeId: "budapest",
  };

  test("replaces the place with the same name, or at the same place", async () => {
    settings = { savedPlaces: { places: [gym, home], updatedAt: 1 } };
    expect(await readSavedPlaces()).toEqual([gym, home]);

    // The same name, trimmed, with another icon: replaced, not added.
    expect(await savePlace({ ...gym, name: " gym ", icon: "heart" })).toEqual([
      { ...gym, name: "gym", icon: "heart" },
      home,
    ]);

    // The same place under another name: replaced too.
    const flat = { ...home, name: "Flat", icon: "pin" };
    const places = await savePlace(flat);
    expect(places).toEqual([flat, { ...gym, name: "gym", icon: "heart" }]);
    expect(saves.at(-1)).toEqual({ savedPlaces: { places, updatedAt: NOW } });
  });

  test("renames or re-icons a place in place, and removes it", async () => {
    settings = { savedPlaces: { places: [gym, home], updatedAt: 1 } };

    const updated = await updateSavedPlace(home, { name: " Flat ", icon: "pin" });
    expect(updated).toEqual([gym, { ...home, name: "Flat", icon: "pin" }]);

    expect(await removeSavedPlace(updated[0])).toEqual([{ ...home, name: "Flat", icon: "pin" }]);
  });

  test("keeps the last twenty", async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      name: `Place ${index}`,
      icon: "pin",
      location: { lat: 47 + index / 100, lng: 19 },
    }));
    settings = { savedPlaces: { places: twenty, updatedAt: 1 } };
    const newest = {
      name: "Newest",
      icon: "star",
      location: { lat: 48, lng: 19 },
    };

    const places = await savePlace(newest);
    expect(places).toHaveLength(20);
    expect(places[0]).toEqual(newest);
    expect(places).not.toContain(twenty.at(-1));
  });
});

describe("forgetRouteHistory", () => {
  test("reads the next account's settings, and its own lists", async () => {
    settings = { savedPlaces: { places: [{ name: "Gym" }], updatedAt: 1 } };
    expect(await readSavedPlaces()).toEqual([{ name: "Gym" }]);

    settings = { savedPlaces: { places: [{ name: "Home" }], updatedAt: 2 } };
    forgetRouteHistory();

    expect(await readSavedPlaces()).toEqual([{ name: "Home" }]);
    expect(await readRouteHistory()).toEqual([]);
    expect(await readFavoriteRoutes()).toEqual([]);
  });
});
