import { describe, expect, test } from "bun:test";
import { chargerFromUrl } from "./charger-url.js";

// A charger's link (#590), as the admin's charger page builds it. The
// end-to-end spec (charger-link.spec.js) checks the map opens on it; these
// check the query it reads.
describe("chargerFromUrl", () => {
  const query = (text) => new URLSearchParams(text);

  test("reads a charger's id and location", () => {
    expect(chargerFromUrl(query("charger=ocm%3A590&lat=47.49791&lng=19.04023"))).toEqual({
      id: "ocm:590",
      location: { lat: 47.49791, lng: 19.04023 },
    });
  });

  test("keeps a charger on the equator or the prime meridian", () => {
    expect(chargerFromUrl(query("charger=ocm%3A1&lat=0&lng=0"))).toEqual({
      id: "ocm:1",
      location: { lat: 0, lng: 0 },
    });
  });

  test("is null without a charger, a coordinate or a number", () => {
    expect(chargerFromUrl(query(""))).toBeNull();
    expect(chargerFromUrl(query("charger=ocm%3A1"))).toBeNull();
    expect(chargerFromUrl(query("charger=ocm%3A1&lat=47.49791"))).toBeNull();
    expect(chargerFromUrl(query("charger=ocm%3A1&lng=19.04023"))).toBeNull();
    expect(chargerFromUrl(query("charger=ocm%3A1&lat=x&lng=19.04023"))).toBeNull();
    expect(chargerFromUrl(query("lat=47.49791&lng=19.04023"))).toBeNull();
  });
});
