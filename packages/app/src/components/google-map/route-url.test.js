import { describe, expect, test } from "bun:test";
import { routeFromUrl, routeUrl } from "./route-url.js";

// A route as a shareable link. The end-to-end spec
// (route-planner.spec.js) checks the button copies it and opening it plans
// the route; these check what the link holds, and what it reads back.
const location = {
  origin: "https://ev.chealt.com",
  pathname: "/en/hu/",
  hash: "#map",
};

const byPlace = {
  origin: { label: "Budapest, Hungary", placeId: "budapest" },
  destination: { label: "Vienna, Austria", placeId: "vienna" },
  corridorKm: 5,
};
const byLocation = {
  origin: { label: "Buda", location: { lat: 47.4979, lng: 19.0402 } },
  destination: { label: "Vie & back", location: { lat: 48.2082, lng: 16.3738 } },
  corridorKm: 2,
};

describe("routeUrl", () => {
  test("describes the ends by place, keeping the page's path and hash", () => {
    expect(routeUrl(byPlace, location)).toBe(
      "https://ev.chealt.com/en/hu/?from=Budapest%2C+Hungary&fromPlace=budapest&to=Vienna%2C+Austria&toPlace=vienna&corridorKm=5#map"
    );
  });

  test("describes the ends by location, to five decimals", () => {
    expect(routeUrl(byLocation, location)).toBe(
      "https://ev.chealt.com/en/hu/?from=Buda&fromLat=47.49790&fromLng=19.04020&to=Vie+%26+back&toLat=48.20820&toLng=16.37380&corridorKm=2#map"
    );
  });

  test("round-trips a missing corridor as none", () => {
    const route = { ...byPlace, corridorKm: undefined };
    expect(routeFromUrl(new URL(routeUrl(route, location)).searchParams)).toEqual({
      origin: byPlace.origin,
      destination: byPlace.destination,
      corridorKm: undefined,
    });
  });
});

describe("routeFromUrl", () => {
  const queryOf = (route) => new URL(routeUrl(route, location)).searchParams;

  test("reads back the route it wrote, both kinds of end", () => {
    expect(routeFromUrl(queryOf(byPlace))).toEqual(byPlace);
    expect(routeFromUrl(queryOf(byLocation))).toEqual(byLocation);
  });

  test("leaves the corridor out when the query doesn't say one", () => {
    expect(
      routeFromUrl(new URLSearchParams("from=Buda&fromPlace=budapest&to=Vie&toPlace=vienna"))
    ).toEqual({
      origin: { label: "Buda", placeId: "budapest" },
      destination: { label: "Vie", placeId: "vienna" },
      corridorKm: undefined,
    });
  });

  test("is null without both ends, or with a bad coordinate", () => {
    expect(routeFromUrl(new URLSearchParams(""))).toBeNull();
    expect(routeFromUrl(new URLSearchParams("from=Buda"))).toBeNull();
    expect(routeFromUrl(new URLSearchParams("to=Vie"))).toBeNull();
    expect(routeFromUrl(new URLSearchParams("from=Buda&to=Vie&toLat=x&toLng=16"))).toBeNull();
    expect(routeFromUrl(new URLSearchParams("from=Buda&to=Vie&toLat=48"))).toBeNull();
  });
});
