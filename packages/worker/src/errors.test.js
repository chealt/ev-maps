import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  MAX_PAGE_REPORTS_PER_DAY,
  deleteOldErrors,
  errorReportResponse,
  fingerprintOf,
  pruneLastRecorded,
  recordWorkerError,
} from "@ev-maps/admin/errors.js";

// An ADMIN_DB stand-in recording the statements run and their values, and the
// page reports the quota has counted for the day.
const fakeDb = () => {
  const runs = [];
  const quota = new Map();
  return {
    runs,
    prepare: (sql) => ({
      bind: (...values) => ({
        run: async () => {
          runs.push({ sql, values });
        },
        // The quota's INSERT ... RETURNING count: null past the day's cap.
        first: async () => {
          const [day, event, dimension, limit] = values;
          const key = `${day}|${event}|${dimension}`;
          const next = (quota.get(key) ?? 0) + 1;
          if (next > limit) {
            return null;
          }
          quota.set(key, next);
          return { count: next };
        },
      }),
    }),
  };
};

const NOW = Date.UTC(2026, 10, 24, 12);

beforeEach(() => setSystemTime(new Date(NOW)));
afterEach(() => {
  setSystemTime();
});

const report = (body, headers = {}) =>
  new Request("https://ev.chealt.com/api/errors", {
    method: "POST",
    headers: { "user-agent": "Chrome", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("fingerprintOf", () => {
  test("groups the same error, whatever its numbers", () => {
    const one = {
      source: "page",
      name: "TypeError",
      message: "Cannot read charger 123",
      stack: "TypeError: Cannot read charger 123\n    at show (app.js:10:5)",
    };
    const two = {
      ...one,
      message: "Cannot read charger 456",
      stack: "TypeError: Cannot read charger 456\n    at show (app.js:11:7)",
    };
    expect(fingerprintOf(one)).toBe(fingerprintOf(two));
    expect(fingerprintOf({ ...one, source: "worker" })).not.toBe(fingerprintOf(one));
    expect(fingerprintOf({ ...one, stack: "    at hide (app.js:1:1)" })).not.toBe(
      fingerprintOf(one)
    );
  });
});

describe("errorReportResponse", () => {
  test("records a page's error with its browser and user", async () => {
    const env = { ADMIN_DB: fakeDb() };
    const response = await errorReportResponse(
      report(
        {
          name: "Error",
          message: "boom",
          stack: "Error: boom\n at x",
          url: "https://ev.chealt.com/en/",
        },
        { "user-agent": "Firefox" }
      ),
      env,
      "user-1"
    );
    expect(response.status).toBe(202);
    const [{ sql, values }] = env.ADMIN_DB.runs;
    expect(sql).toContain("INSERT INTO errors");
    expect(values.slice(1, 6)).toEqual([
      "page",
      "Error",
      "boom",
      "Error: boom\n at x",
      "https://ev.chealt.com/en/",
    ]);
    expect(values[8]).toBe("Firefox");
    expect(values[9]).toBe("user-1");
  });

  test("clips long values", async () => {
    const env = { ADMIN_DB: fakeDb() };
    await errorReportResponse(report({ message: "x".repeat(5000) }), env, null);
    expect(env.ADMIN_DB.runs[0].values[3]).toHaveLength(1000);
  });

  test("stops recording page reports past the day's cap, and starts again the next day", async () => {
    setSystemTime(new Date(NOW));
    const env = { ADMIN_DB: fakeDb() };
    for (let index = 0; index < MAX_PAGE_REPORTS_PER_DAY; index++) {
      const response = await errorReportResponse(report({ message: `boom ${index}` }), env, null);
      expect(await response.json()).toEqual({ recorded: true });
    }
    expect(env.ADMIN_DB.runs).toHaveLength(MAX_PAGE_REPORTS_PER_DAY);
    const refused = await errorReportResponse(report({ message: "one more" }), env, null);
    expect(refused.status).toBe(202);
    expect(await refused.json()).toEqual({ recorded: false });
    expect(env.ADMIN_DB.runs).toHaveLength(MAX_PAGE_REPORTS_PER_DAY);
    setSystemTime(new Date(NOW + 24 * 60 * 60 * 1000));
    const nextDay = await errorReportResponse(report({ message: "the next day" }), env, null);
    expect(await nextDay.json()).toEqual({ recorded: true });
    expect(env.ADMIN_DB.runs).toHaveLength(MAX_PAGE_REPORTS_PER_DAY + 1);
  });

  test("records a report when the quota can't be read", async () => {
    const db = fakeDb();
    const prepare = db.prepare;
    db.prepare = (sql) => {
      if (sql.includes("usage_daily")) {
        throw new Error("no such table");
      }
      return prepare(sql);
    };
    const response = await errorReportResponse(report({ message: "boom" }), { ADMIN_DB: db }, null);
    expect(await response.json()).toEqual({ recorded: true });
    expect(db.runs).toHaveLength(1);
  });

  test("records repeated page reports: only the Worker's are de-duplicated", async () => {
    const env = { ADMIN_DB: fakeDb() };
    const body = { message: "boom", stack: "Error: boom" };
    await errorReportResponse(report(body), env, null);
    await errorReportResponse(report(body), env, null);
    expect(env.ADMIN_DB.runs).toHaveLength(2);
  });

  test("refuses what isn't an error report", async () => {
    const env = { ADMIN_DB: fakeDb() };
    expect((await errorReportResponse(report("nope"), env, null)).status).toBe(400);
    expect((await errorReportResponse(report({ stack: "x" }), env, null)).status).toBe(400);
    expect(
      (await errorReportResponse(report({ message: "x".repeat(20000) }), env, null)).status
    ).toBe(413);
    const get = new Request("https://ev.chealt.com/api/errors");
    expect((await errorReportResponse(get, env, null)).status).toBe(405);
    expect(env.ADMIN_DB.runs).toHaveLength(0);
  });
});

describe("recordWorkerError", () => {
  test("records the Worker's error once a minute", async () => {
    setSystemTime(new Date(NOW));
    const env = { ADMIN_DB: fakeDb() };
    const error = new Error("Overpass failed");
    await recordWorkerError(env, error, { context: "import amenities 47,19" });
    await recordWorkerError(env, error, { context: "import amenities 47,19" });
    expect(env.ADMIN_DB.runs).toHaveLength(1);
    expect(env.ADMIN_DB.runs[0].values[1]).toBe("worker");
    expect(env.ADMIN_DB.runs[0].values[7]).toBe("import amenities 47,19");
  });

  test("records the same Worker error again after the repeat window", async () => {
    const env = { ADMIN_DB: fakeDb() };
    const error = new Error("Database busy");
    setSystemTime(new Date(NOW));
    await recordWorkerError(env, error, { context: "statuses eipa" });
    setSystemTime(new Date(NOW + 60 * 1000));
    await recordWorkerError(env, error, { context: "statuses eipa" });
    expect(env.ADMIN_DB.runs).toHaveLength(2);
  });

  test("does nothing without the admin database", async () => {
    await recordWorkerError({}, new Error("nowhere to go"));
  });
});

describe("pruneLastRecorded", () => {
  test("drops the fingerprints older than the repeat window", () => {
    const recorded = new Map([
      ["old", NOW - 60 * 1000],
      ["fresh", NOW - 59 * 1000],
    ]);
    pruneLastRecorded(recorded, NOW);
    expect([...recorded.keys()]).toEqual(["fresh"]);
  });
});

describe("deleteOldErrors", () => {
  test("deletes errors older than 30 days", async () => {
    const env = { ADMIN_DB: fakeDb() };
    setSystemTime(new Date(Date.UTC(2026, 10, 24, 12)));
    try {
      await deleteOldErrors(env);
    } finally {
      setSystemTime();
    }
    const [{ sql, values }] = env.ADMIN_DB.runs;
    expect(sql).toContain("DELETE FROM errors");
    expect(values[0]).toBe(Date.UTC(2026, 9, 25, 12));
  });
});
