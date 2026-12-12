import { describe, expect, test } from "bun:test";
import { overpassClient } from "./overpass-client.js";
import { OVERPASS_URLS } from "./overpass.js";

const hostOf = (url) => new URL(url).host;

describe("overpass", () => {
  test("keeps both VK Maps frontends, so one frontend's outage isn't an import failure", async () => {
    // maps.vk.com answered with a 522 while maps.mail.ru answered the same
    // queries.
    const asked = [];
    const fetchOverpass = overpassClient({
      urls: OVERPASS_URLS,
      timeoutMs: 1000,
      sleep: async () => {},
      fetchImpl: async (url) => {
        const host = hostOf(url);
        asked.push(host);
        if (host === "maps.mail.ru") {
          return new Response(JSON.stringify({ elements: [{ type: "node", id: 1 }] }), {
            status: 200,
          });
        }
        return new Response("", { status: 522 });
      },
    });

    expect(await fetchOverpass("q")).toEqual([{ type: "node", id: 1 }]);
    expect(asked).toContain("maps.mail.ru");
  });

  test("leaves out overpass.private.coffee while it only answers with a runtime error", () => {
    expect(OVERPASS_URLS.map(hostOf)).not.toContain("overpass.private.coffee");
  });
});
