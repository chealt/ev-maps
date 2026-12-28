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

// A response that never comes: only the request's signal ends it.
const stalled = (_url, { signal }) => {
  if (signal.aborted) {
    return Promise.reject(signal.reason);
  }
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });
};
// An already-aborted signal, so a timeout test doesn't wait on a real timer.
const timedOutSignal = () =>
  AbortSignal.abort(new DOMException("The operation timed out.", "TimeoutError"));
const answered = () =>
  Promise.resolve(
    Response.json({ data: [{ point_id: 1, status: { availability: 1, status: 1 } }] })
  );

// Five past: only EIPA is due, and no hourly prices.
const FIVE_PAST = Date.UTC(2026, 0, 1, 12, 5);

describe("live status", () => {
  beforeEach(() => setSystemTime(new Date(FIVE_PAST)));
  afterEach(() => {
    setSystemTime();
    mock.restore();
  });

  const quietly = () => {
    for (const method of ["log", "warn", "error"]) {
      spyOn(console, method).mockImplementation(() => {});
    }
    // Each attempt's timeout, without waiting on a real timer.
    spyOn(AbortSignal, "timeout").mockImplementation(timedOutSignal);
  };

  test("saves EIPA's statuses when the retry after a timeout answers", async () => {
    quietly();
    const fetchSpy = spyOn(globalThis, "fetch")
      .mockImplementationOnce(stalled)
      .mockImplementationOnce(answered);
    const env = { EIPA_TOKEN: "token", DB: fakeDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(env.DB.batches).toHaveLength(1);
    expect(env.DB.batches[0].some(({ values }) => values[2].includes('"eipa:7"'))).toBe(true);
  });

  test("keeps the previous snapshot and finishes when both attempts time out", async () => {
    quietly();
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(stalled);
    const env = { EIPA_TOKEN: "token", DB: fakeDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(env.DB.batches).toHaveLength(0);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(/^Statuses: eipa failed after [\d.]+s:$/),
      expect.any(String)
    );
  });

  test("records how long EIPA's live download ran, both attempts included", async () => {
    setSystemTime(new Date(FIVE_PAST));
    // Each fake attempt "runs" two and a half minutes by moving the clock, then
    // times out.
    let elapsed = 0;
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async () => {
      elapsed += 150 * 1000;
      setSystemTime(new Date(FIVE_PAST + elapsed));
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    spyOn(console, "warn").mockImplementation(() => {});
    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    const env = { EIPA_TOKEN: "token", DB: fakeDb(), ADMIN_DB: adminDb() };

    await refreshStatuses(env, FIVE_PAST);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(env.ADMIN_DB.runs).toHaveLength(1);
    expect(env.ADMIN_DB.runs[0].values[7]).toBe("statuses eipa after 300.0s");
    expect(consoleSpy.mock.calls[0][0]).toBe("Statuses: eipa failed after 300.0s:");
  });
});
