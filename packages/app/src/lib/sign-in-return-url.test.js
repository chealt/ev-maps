import { describe, expect, test } from "bun:test";
import { returnUrl } from "./sign-in-return-url.js";

const page = (path, query = "") => `https://ev.chealt.com${path}${query}`;

describe("returnUrl", () => {
  test("comes back to the same page, path and query", () => {
    expect(returnUrl({ failed: false, href: page("/en/") })).toBe("/en/");
    expect(returnUrl({ failed: false, href: page("/pl/hu/", "?from=Buda") })).toBe(
      "/pl/hu/?from=Buda"
    );
  });

  test("drops an old sign-in error marker", () => {
    expect(returnUrl({ failed: false, href: page("/en/", "?sign-in-error=&to=Vie") })).toBe(
      "/en/?to=Vie"
    );
  });

  test("marks the page when a sign-in failed", () => {
    const url = new URL(returnUrl({ failed: true, href: page("/hu/") }), "https://ev.chealt.com");
    expect(url.pathname).toBe("/hu/");
    expect(url.searchParams.get("sign-in-error")).toBe("");
  });
});
