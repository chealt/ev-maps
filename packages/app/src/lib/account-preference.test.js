import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";

// The device's storage and the account, in memory; and a session the tests
// can sign in and out of. Both modules are mocked before the preference is
// loaded, so a test never touches localStorage, the API or the real session.
const NOW = Date.UTC(2026, 10, 24, 12);
const stored = new Map();
const realLocalStorage = globalThis.localStorage;

let signedIn = false;
const sessionListeners = [];
let settings = null;
const saves = [];
mock.module("./account-settings.js", () => ({
  fetchAccountSettings: async () => settings,
  saveAccountSettings: async (sections) => {
    saves.push(sections);
    return true;
  },
}));
mock.module("./session.js", () => ({
  isSignedIn: () => signedIn,
  onSessionChange: (listener) => sessionListeners.push(listener),
}));

const { createAccountPreference } = await import("./account-preference.js?test");

afterAll(() => {
  mock.restore();
});
afterEach(() => {
  setSystemTime();
  if (realLocalStorage === undefined) {
    delete globalThis.localStorage;
  } else {
    globalThis.localStorage = realLocalStorage;
  }
});
beforeEach(() => {
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => {
      stored.set(key, String(value));
    },
    removeItem: (key) => stored.delete(key),
  };
  stored.clear();
  saves.length = 0;
  sessionListeners.length = 0;
  signedIn = false;
  settings = null;
  setSystemTime(new Date(NOW));
});

const preference = (storageKey = "ev-maps:test") =>
  createAccountPreference({ storageKey, section: "test", field: "value", values: ["a", "b"] });

// The listener's sync with the account is async; let it finish.
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) {
    await Promise.resolve();
  }
};
const signIn = async () => {
  signedIn = true;
  for (const listener of sessionListeners) {
    listener(true);
  }
  await settle();
};

describe("createAccountPreference", () => {
  test("reads the device's choice, and ignores what isn't one", () => {
    stored.set("ev-maps:test", JSON.stringify({ value: "b", updatedAt: 5 }));
    expect(preference().get()).toBe("b");

    stored.set("ev-maps:test", JSON.stringify({ value: "c", updatedAt: 5 }));
    expect(preference().get()).toBeNull();

    stored.set("ev-maps:test", "not json");
    expect(preference().get()).toBeNull();
  });

  test("takes the account's choice when it's newer, and tells the listeners", async () => {
    stored.set("ev-maps:test", JSON.stringify({ value: "a", updatedAt: 1 }));
    const choice = preference();
    const seen = [];
    choice.onChange((value) => seen.push(value));
    settings = { test: { value: "b", updatedAt: 2 } };

    await signIn();

    expect(choice.get()).toBe("b");
    expect(seen).toEqual(["b"]);
    expect(stored.get("ev-maps:test")).toBe(JSON.stringify({ value: "b", updatedAt: 2 }));
    expect(saves).toEqual([]);
  });

  test("saves this device's newer choice to the account", async () => {
    stored.set("ev-maps:test", JSON.stringify({ value: "b", updatedAt: 3 }));
    const choice = preference();
    settings = { test: { value: "a", updatedAt: 2 } };

    await signIn();

    expect(choice.get()).toBe("b");
    expect(saves).toEqual([{ test: { value: "b", updatedAt: 3 } }]);
  });

  test("saves a choice made while signed in, at the current time", async () => {
    const choice = preference();
    await signIn();

    choice.set("a");

    expect(choice.get()).toBe("a");
    expect(JSON.parse(stored.get("ev-maps:test"))).toEqual({ value: "a", updatedAt: NOW });
    expect(saves).toEqual([{ test: { value: "a", updatedAt: NOW } }]);
  });
});
