import { afterAll, describe, expect, mock, test } from "bun:test";

// The API's answer is faked: these test a route's line, not the Worker.
const requests = [];
mock.module("@ev-maps/ui/fetch-json.js", () => ({
  fetchJson: async (url, init) => {
    requests.push({ url, init });
    return { chargers: [], full: false };
  },
}));
const { CORRIDOR_KM, fetchChargersAlongRoute, pathBounds, thinPath, toLatLng } =
  await import("./route.js?test");

afterAll(() => mock.restore());

const point = (id, lat, lng) => ({ id, lat, lng });
const idsOf = (path) => path.map(({ id }) => id);

describe("thinPath", () => {
  // A point closer than 200 m to the last kept one adds nothing to a
  // corridor of even 1 km.
  test("keeps the first and last, and points at least 200 m apart", () => {
    // Along the equator, 0.001° is about 111 m.
    const path = [
      point("start", 0, 0),
      point("near", 0, 0.001),
      point("far", 0, 0.003),
      point("end", 0, 0.004),
    ];
    expect(idsOf(thinPath(path))).toEqual(["start", "far", "end"]);
  });

  test("keeps the first and last whatever the step", () => {
    const path = [point("start", 0, 0), point("end", 0, 0.0001)];
    expect(idsOf(thinPath(path))).toEqual(["start", "end"]);
  });

  test("widens the step until the route fits the API's 5000 points", () => {
    const path = Array.from({ length: 5001 }, (_, index) => point(index, 0, index * 0.002));
    const kept = thinPath(path);
    expect(kept.length).toBeLessThanOrEqual(5000);
    expect(kept[0]).toBe(path[0]);
    expect(kept.at(-1)).toBe(path.at(-1));
  });
});

describe("pathBounds", () => {
  test("the route's rectangle", () => {
    expect(
      pathBounds([
        { lat: 47.5, lng: 19.04 },
        { lat: 48.2, lng: 16.37 },
        { lat: 47.8, lng: 18.0 },
      ])
    ).toEqual({ north: 48.2, south: 47.5, east: 19.04, west: 16.37 });
  });
});

describe("toLatLng", () => {
  test("reads Google's LatLng methods and plain points", () => {
    expect(toLatLng({ lat: () => 47.5, lng: () => 19.04 })).toEqual({ lat: 47.5, lng: 19.04 });
    expect(toLatLng({ lat: 47.5, lng: 19.04 })).toEqual({ lat: 47.5, lng: 19.04 });
  });
});

describe("fetchChargersAlongRoute", () => {
  test("posts the thinned path to five decimals, with the corridor", async () => {
    requests.length = 0;
    const path = [
      { lat: 47.497912345, lng: 19.040234567 },
      { lat: 47.49795, lng: 19.04025 },
      { lat: 48.208212345, lng: 16.373834567 },
    ];

    expect(await fetchChargersAlongRoute(path, 2)).toEqual({ chargers: [], full: false });

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("/api/chargers/route");
    expect(requests[0].init).toMatchObject({
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    // The near point is under 200 m from the first: left out.
    expect(JSON.parse(requests[0].init.body)).toEqual({
      path: [
        [47.49791, 19.04023],
        [48.20821, 16.37383],
      ],
      corridorKm: 2,
    });
  });

  test("uses the default corridor", async () => {
    requests.length = 0;
    await fetchChargersAlongRoute([
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.01 },
    ]);
    expect(JSON.parse(requests[0].init.body).corridorKm).toBe(CORRIDOR_KM);
  });
});
