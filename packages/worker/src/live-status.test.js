import { afterEach, describe, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { refreshStatuses } from "./live-status.js";

// A DB stand-in: the point pools for the EIPA refresh.
const sourceDb = () => ({
  prepare: () => ({
    bind: () => ({
      all: async () => ({ results: [{ value: JSON.stringify({ 100: 95424 }) }] }),
    }),
  }),
});

// An ADMIN_DB stand-in recording the statements run and their values.
const adminDb = () => {
  const runs = [];
  return {
    runs,
    prepare: (sql) => ({
      bind: (...values) => ({
        run: async () => {
          runs.push({ sql, values });
        },
      }),
    }),
  };
};

const NOW = Date.UTC(2026, 10, 24, 12, 5);

afterEach(() => {
  setSystemTime();
  mock.restore();
});

describe("refreshStatuses", () => {
  test("records how long EIPA's live download ran before it timed out", async () => {
    setSystemTime(new Date(NOW));
    // The fake download "runs" five minutes by moving the clock, then times out.
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async () => {
      setSystemTime(new Date(NOW + 5 * 60 * 1000));
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    const env = { EIPA_TOKEN: "token", DB: sourceDb(), ADMIN_DB: adminDb() };
    await refreshStatuses(env, NOW);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(env.ADMIN_DB.runs).toHaveLength(1);
    expect(env.ADMIN_DB.runs[0].values[7]).toBe("statuses eipa after 300.0s");
    expect(consoleSpy.mock.calls[0][0]).toBe("Statuses: eipa failed after 300.0s:");
  });
});
