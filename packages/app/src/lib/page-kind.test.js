import { describe, expect, test } from "bun:test";
import { pageKind } from "./page-kind.js";

describe("pageKind", () => {
  test("is home for a language's root, with or without its slash", () => {
    expect(pageKind("/en")).toBe("home");
    expect(pageKind("/en/")).toBe("home");
    expect(pageKind("/pl/hu/")).toBe("country");
  });

  test("is legal for the privacy policy and the terms", () => {
    expect(pageKind("/en/privacy/")).toBe("legal");
    expect(pageKind("/hu/terms/")).toBe("legal");
  });

  test("is null for the pages that aren't counted", () => {
    expect(pageKind("/en/admin/")).toBeNull();
    expect(pageKind("/en/admin/errors/")).toBeNull();
    expect(pageKind("/en/suggestions/")).toBeNull();
    expect(pageKind("/en/places/")).toBeNull();
  });
});
