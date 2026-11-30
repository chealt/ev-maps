import { describe, expect, test } from "bun:test";
import { manifest } from "./manifest.js";

// The icons are served from public/.
const iconFile = (src) => Bun.file(new URL(`../../public${src}`, import.meta.url));

describe("manifest", () => {
  test("describes the app in the language", () => {
    const app = { name: "EV Maps", start_url: "/", display: "standalone" };
    expect(manifest("en")).toMatchObject({
      ...app,
      lang: "en",
      description: "Find electric vehicle charging stations near you",
    });
    expect(manifest("pl")).toMatchObject({
      ...app,
      lang: "pl",
      description: "Znajdź stacje ładowania samochodów elektrycznych w pobliżu",
    });
    expect(manifest("hu")).toMatchObject({
      ...app,
      lang: "hu",
      description: "Találd meg a közeli elektromosautó-töltőállomásokat",
    });
  });

  test("has PNG icons for every purpose, which are in public/", async () => {
    const { icons } = manifest("en");
    expect(icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual([
      "192x192 any",
      "512x512 any",
      "512x512 maskable",
    ]);
    for (const { src, type } of icons) {
      expect(type).toBe("image/png");
      // A PNG file's signature: \x89PNG.
      const head = new Uint8Array(await iconFile(src).slice(0, 4).arrayBuffer());
      expect([...head]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
  });
});
