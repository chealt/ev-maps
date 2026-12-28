import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { map } from "./pl/map.js";

// The page's language and its messages, as Layout.astro bakes them in; the
// global is put back after each test, and a fresh module instance keeps its
// cached messages from leaking into the other test files.
const realDocument = globalThis.document;
const { message } = await import("@ev-maps/ui/messages.js?plurals");

beforeEach(() => {
  globalThis.document = {
    documentElement: { lang: "pl" },
    getElementById: () => ({ textContent: JSON.stringify({ messages: map.messages }) }),
  };
});
afterEach(() => {
  if (realDocument === undefined) {
    delete globalThis.document;
  } else {
    globalThis.document = realDocument;
  }
});

describe("message's plural forms", () => {
  test("picks Polish's form for each count", () => {
    expect(message("chargersFound", { count: 1 })).toBe("Znaleziono 1 stację ładowania");
    expect(message("chargersFound", { count: 3 })).toBe("Znaleziono 3 stacje ładowania");
    expect(message("chargersFound", { count: 5 })).toBe("Znaleziono 5 stacji ładowania");
    expect(message("chargersFound", { count: 22 })).toBe("Znaleziono 22 stacje ładowania");
  });
});

describe("French plural forms", () => {
  test("treat 0 and 1 as one, and larger counts as other", () => {
    const rules = new Intl.PluralRules("fr");
    expect(rules.select(0)).toBe("one");
    expect(rules.select(1)).toBe("one");
    expect(rules.select(2)).toBe("other");
  });
});
