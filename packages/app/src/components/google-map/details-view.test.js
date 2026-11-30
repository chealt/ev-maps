import { describe, expect, test } from "bun:test";
import { PIN_SIZE, isPinCovered, visibleAreaPan, worldPixel } from "./details-view.js";

// A wide map at New York, zoom 12, with the details panel on its left; and a
// narrow one with the panel as a bottom sheet.
const CENTER = { lat: 40.7128, lng: -74.006 };
const wide = { center: CENTER, zoom: 12, width: 1280, height: 720 };
const sidePanel = { left: 16, top: 80, width: 400, height: 400 };
const narrow = { center: CENTER, zoom: 12, width: 400, height: 800 };
const bottomSheet = { left: 0, top: 500, width: 400, height: 300 };

// The location at a pixel of the map (x right, y down from its top left).
const locationAt = (map, x, y) => {
  const scale = 256 * 2 ** map.zoom;
  const center = worldPixel(map.center, map.zoom);
  const worldX = center.x + x - map.width / 2;
  const worldY = center.y + y - map.height / 2;
  const lng = (worldX / scale) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * worldY) / scale))) * 180) / Math.PI;
  return { lat, lng };
};

describe("worldPixel", () => {
  test("puts 0,0 in the middle of the world's map, which doubles each zoom", () => {
    expect(worldPixel({ lat: 0, lng: 0 }, 0)).toEqual({ x: 128, y: 128 });
    expect(worldPixel({ lat: 0, lng: 0 }, 1)).toEqual({ x: 256, y: 256 });
    expect(worldPixel({ lat: 0, lng: -180 }, 0).x).toBe(0);
  });

  test("goes up north, and stays a number at the poles", () => {
    expect(worldPixel({ lat: 45, lng: 0 }, 0).y).toBeLessThan(128);
    expect(Number.isFinite(worldPixel({ lat: 90, lng: 0 }, 0).y)).toBe(true);
    expect(Number.isFinite(worldPixel({ lat: -90, lng: 0 }, 0).y)).toBe(true);
  });
});

describe("isPinCovered", () => {
  test("the pin under the side panel is covered, one right of it isn't", () => {
    expect(isPinCovered(locationAt(wide, 200, 300), wide, sidePanel)).toBe(true);
    expect(isPinCovered(locationAt(wide, 900, 300), wide, sidePanel)).toBe(false);
  });

  test("counts the pin standing above its location, half a pin either side", () => {
    // The location just below the panel: the pin reaches up into it.
    expect(isPinCovered(locationAt(wide, 200, 490), wide, sidePanel)).toBe(true);
    expect(isPinCovered(locationAt(wide, 200, 480 + PIN_SIZE + 1), wide, sidePanel)).toBe(false);
    // Just right of the panel: the pin's left half is still under it.
    expect(isPinCovered(locationAt(wide, 430, 300), wide, sidePanel)).toBe(true);
    expect(isPinCovered(locationAt(wide, 416 + PIN_SIZE / 2 + 1, 300), wide, sidePanel)).toBe(
      false
    );
    // Above the panel: the pin ends at its location.
    expect(isPinCovered(locationAt(wide, 200, 79), wide, sidePanel)).toBe(false);
  });

  test("the bottom sheet covers the pins at the bottom of the map", () => {
    expect(isPinCovered(locationAt(narrow, 200, 700), narrow, bottomSheet)).toBe(true);
    expect(isPinCovered(locationAt(narrow, 200, 400), narrow, bottomSheet)).toBe(false);
  });
});

describe("visibleAreaPan", () => {
  test("centers in the part right of a side panel", () => {
    // The visible part is 416..1280 wide: its middle is 848, 208 right of
    // the map's; panning left by that moves the content right.
    expect(visibleAreaPan(wide, sidePanel)).toEqual({ x: -208, y: 0 });
  });

  test("centers above a bottom sheet", () => {
    // The visible part is 0..500 high: its middle is 250, 150 above the
    // map's.
    expect(visibleAreaPan(narrow, bottomSheet)).toEqual({ x: 0, y: 150 });
  });

  test("takes a panel a pixel short of the map's width for a bottom sheet", () => {
    expect(visibleAreaPan(narrow, { ...bottomSheet, width: 399 })).toEqual({ x: 0, y: 150 });
  });
});
