import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  cellCollector,
  cellFiles,
  center,
  featureId,
  placeCells,
  splitLines,
} from "./osm-cells.js";

const FIXTURE = new URL("./fixtures/osm.geojsonseq", import.meta.url);

const collect = async () => {
  const collector = cellCollector();
  for (const line of (await readFile(FIXTURE, "utf8")).split("\n")) {
    collector.add(line);
  }
  return collector.result();
};

describe("osm-cells", () => {
  test("splits lines only at newlines, across chunks", async () => {
    const first = JSON.stringify({ name: "a\u2028b\u2029c" });
    const lines = await Array.fromAsync(
      splitLines([first.slice(0, 11), `${first.slice(11)}\n{"id"`, ":2}\n", "last"])
    );
    expect(lines).toEqual([first, '{"id":2}', "last"]);
  });

  test("puts chargers in their cell as Overpass-like elements", async () => {
    const cells = await collect();
    expect(cells.get("47,19").chargers).toEqual([
      {
        type: "node",
        id: 1,
        lat: 47.5,
        lon: 19.5,
        tags: { amenity: "charging_station", name: "Budapest", "socket:type2": "2" },
      },
    ]);
    expect(cells.get("47,20").chargers).toEqual([
      {
        type: "way",
        id: 2,
        center: { lat: 47.2, lon: 20.2 },
        tags: { amenity: "charging_station", operator: "MOL" },
      },
    ]);
  });

  test("leaves out what's outside the region", async () => {
    const cells = await collect();
    expect(cells.has("47,5")).toBe(false);
    expect(cells.size).toBe(21 * 29);
  });

  test("puts places in every cell within the margin, by kind", async () => {
    const cells = await collect();
    expect(cells.get("47,19").places).toEqual([
      { bit: 1, lat: 47.5005, lng: 19.5 },
      { bit: 4, lat: 47.9995, lng: 19.5 },
      { bit: 8, lat: 47.3, lng: 19.3 },
      { bit: 2, lat: 47.7, lng: 19.7 },
    ]);
    // 55 m south of the cell: within the 150 m margin.
    expect(cells.get("48,19").places).toEqual([{ bit: 4, lat: 47.9995, lng: 19.5 }]);
    expect(cells.get("46,19").places).toEqual([]);
  });

  test("writes the cells and a manifest with the attribution", async () => {
    const files = cellFiles(await collect(), "2025-01-02T03:04:05Z");
    const cell = files.find(({ key }) => key === "cells/47,19.json").data;
    expect(cell).toMatchObject({
      license: "ODbL 1.0, © OpenStreetMap contributors",
      attribution: "© OpenStreetMap contributors",
      timestamp: "2025-01-02T03:04:05Z",
    });
    const manifest = files.at(-1);
    expect(manifest.key).toBe("manifest.json");
    expect(manifest.data.timestamp).toBe("2025-01-02T03:04:05Z");
    expect(manifest.data.license).toBe("ODbL 1.0, © OpenStreetMap contributors");
    expect(manifest.data.cells).toHaveLength(21 * 29);
    expect(manifest.data.counts["47,19"]).toEqual({ chargers: 1, places: 4 });
    expect(manifest.data.counts["48,19"]).toEqual({ chargers: 0, places: 1 });
  });

  test("reads the IDs and centers osmium writes", () => {
    expect(featureId({ id: "r6" })).toEqual({ type: "relation", id: 6 });
    expect(featureId({ id: "way/9" })).toEqual({ type: "way", id: 9 });
    expect(featureId({ properties: { "@type": "node", "@id": 3 } })).toEqual({
      type: "node",
      id: 3,
    });
    expect(featureId({ id: 12 })).toBeNull();
    expect(
      center({
        type: "LineString",
        coordinates: [
          [0, 0],
          [2, 4],
        ],
      })
    ).toEqual({
      lat: 2,
      lon: 1,
    });
    expect(center(null)).toBeNull();
    expect(placeCells({ lat: 70, lng: 20 })).toEqual([]);
  });
});
