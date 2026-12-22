// Daily caps on what the public endpoints and traffic can write to the admin
// database, counted in usage_daily (one row per day, event and dimension).

const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

// Reserves `count` rows of the day's quota for `dimension` under `event`: the
// update only runs while the new count fits, so concurrent requests can't
// exceed the cap. Returns whether the rows were reserved.
const reserveDailyQuota = async (db, event, dimension, count, limit, now) => {
  if (count > limit) {
    return false;
  }
  const row = await db
    .prepare(
      `INSERT INTO usage_daily (day, event, dimension, count) VALUES (?, ?, ?, ?)
       ON CONFLICT (day, event, dimension) DO UPDATE SET count = count + excluded.count
       WHERE count <= ? - excluded.count
       RETURNING count`
    )
    .bind(dayOf(now), event, dimension, count, limit)
    .first();
  return Boolean(row);
};

// The cap on stored spans a day, shared by the pages' telemetry and the
// Worker's traces (src/telemetry.js, src/tracing.js).
const TELEMETRY_QUOTA_EVENT = "telemetry";
const MAX_SPANS_PER_DAY = 50_000;

export { MAX_SPANS_PER_DAY, TELEMETRY_QUOTA_EVENT, reserveDailyQuota };
