import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  spyOn,
  test,
} from "bun:test";
import { refreshStatuses } from "./live-status.js";

// A DB stand-in: EIPA's point-pools metadata, and the snapshot batches saved.
const fakeDb = () => {
  const batches = [];
  return {
    batches,
    prepare: (sql) => ({
      bind: (...values) => ({
        sql,
        values,
        all: async () => ({
          results: sql.includes("source_metadata") ? [{ value: JSON.stringify({ 1: 7 }) }] : [],
        }),
      }),
    }),
    batch: async (statements) => {
      batches.push(statements);
    },
  };
};

const answered = () =>
  Promise.resolve(
    Response.json({ data: [{ point_id: 1, status: { availability: 1, status: 1 } }] })
  );
const networkLost = () => Promise.reject(new Error("Network connection lost."));
const timedOut = () =>
  Promise.reject(
    Object.assign(new Error("The operation was aborted due to timeout"), {
      name: "TimeoutError",
    })
  );

// Five past: only EIPA is due, and no hourly prices.
const FIVE_PAST = Date.UTC(2026, 0, 1, 12, 5);

describe("refreshStatuses", () => {
  beforeEach(() => setSystemTime(new Date(FIVE_PAST)));
  afterEach(() => {
    setSystemTime();
    mock.restore();
  });

  const quietly = () => {
    for (const method of ["log", "warn", "error"]) {
      spyOn(console, method).mockImplementation(() => {});
    }
  };

  test("retries a refresh whose connection was lost and saves its statuses", async () => {
    quietly();
    const fetchSpy = spyOn(globalThis, "fetch")
      .mockImplementationOnce(networkLost)
      .mockImplementationOnce(answered);
    const env = { EIPA_TOKEN: "token", DB: fakeDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(env.DB.batches).toHaveLength(1);
    expect(env.DB.batches[0].some(({ values }) => values[2].includes('"eipa:7"'))).toBe(true);
  });

  test("gives up when the connection is lost again, keeping the old snapshot", async () => {
    quietly();
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(networkLost);
    const env = { EIPA_TOKEN: "token", DB: fakeDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(env.DB.batches).toHaveLength(0);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(/^Statuses: eipa failed after \d+\.\ds:$/),
      "Network connection lost."
    );
  });

  // downloadEipa retries a timeout once itself (see eipa.js), so the
  // refresh doesn't add another try; an error status isn't retried at all.
  test("doesn't add a retry to a timeout, nor retry an error status", async () => {
    quietly();
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(timedOut);
    const env = { EIPA_TOKEN: "token", DB: fakeDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockImplementation(() => Promise.resolve(new Response("", { status: 503 })));
    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(env.DB.batches).toHaveLength(0);
  });
});
