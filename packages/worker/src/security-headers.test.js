import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SECURITY_HEADERS, withSecurityHeaders } from "./security-headers.js";

describe("withSecurityHeaders", () => {
  test("adds every security header, keeping the response", async () => {
    const response = withSecurityHeaders(
      new Response("{}", {
        status: 201,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      })
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
    expect(await response.text()).toBe("{}");
  });

  test("replaces a header a route set differently", () => {
    const response = withSecurityHeaders(
      new Response(null, { headers: { "x-frame-options": "SAMEORIGIN" } })
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  test("the static files' _headers sets the same headers", () => {
    const lines = readFileSync(new URL("../../app/public/_headers", import.meta.url), "utf8")
      .split("\n")
      .map((line) => line.trim().toLowerCase());
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(lines).toContain(`${name}: ${value}`.toLowerCase());
    }
  });
});
