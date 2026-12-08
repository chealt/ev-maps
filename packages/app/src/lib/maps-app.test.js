import { describe, expect, test } from "bun:test";
import { MAPS_APPS, mapsApp, mapsAppUrl } from "./maps-app.js";

const charger = { lat: 40.7128, lng: -74.006 };

describe("mapsAppUrl", () => {
  test("opens Google Maps at the charger's location", () => {
    expect(mapsAppUrl("google", charger, "Downtown charger")).toBe(
      "https://www.google.com/maps/search/?api=1&query=40.7128%2C-74.006"
    );
  });

  test("opens OpenStreetMap at the charger's location", () => {
    expect(mapsAppUrl("osm", charger, "Downtown charger")).toBe(
      "https://www.openstreetmap.org/?mlat=40.7128&mlon=-74.006#map=18/40.7128/-74.006"
    );
  });

  test("opens Apple Maps with the charger's name, or its location without one", () => {
    expect(mapsAppUrl("apple", charger, "Downtown charger")).toBe(
      "https://maps.apple.com/?ll=40.7128,-74.006&q=Downtown%20charger"
    );
    expect(mapsAppUrl("apple", charger, "")).toBe(
      "https://maps.apple.com/?ll=40.7128,-74.006&q=40.7128%2C-74.006"
    );
  });

  test("uses Google Maps until the user chooses another app", () => {
    expect(MAPS_APPS).toEqual(["google", "osm", "apple"]);
    expect(mapsApp()).toBe("google");
  });
});
