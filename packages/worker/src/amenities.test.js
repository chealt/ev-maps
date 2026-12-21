import { describe, expect, test } from "bun:test";
import { amenityIds, amenityMasks } from "./amenities.js";

// Meters to degrees of latitude, and of longitude at latitude 47.
const north = (meters) => meters / 111320;
const east = (meters) => meters / (111320 * Math.cos((47 * Math.PI) / 180));

describe("amenityMasks", () => {
  test("marks the kinds within 150 m of each charger", () => {
    const charger = { lat: 47.5, lng: 19.05 };
    const far = { lat: 47.6, lng: 19.05 };
    const places = [
      { bit: 1, lat: 47.5 + north(100), lng: 19.05 },
      { bit: 2, lat: 47.5, lng: 19.05 + east(140) },
      { bit: 4, lat: 47.5 + north(160), lng: 19.05 },
      { bit: 8, lat: 47.5 + north(120), lng: 19.05 + east(120) },
    ];
    expect(amenityMasks([charger, far], places, 47.5)).toEqual([3, 0]);
  });
});

describe("amenityIds", () => {
  test("names the kinds in a mask", () => {
    expect(amenityIds(5)).toEqual(["coffee", "restaurant"]);
    expect(amenityIds(0)).toEqual([]);
  });
});
