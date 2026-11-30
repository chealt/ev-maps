-- Chargers' time-of-use tariffs (#497): the per-kWh price for each hour of
-- the day (0-23, in the source's time zone) as a JSON array of 24 numbers,
-- from sources whose tariffs state them (IRVE). The price history uses them
-- for its hour-of-day averages instead of observations.
CREATE TABLE charger_price_schedules (
  charger_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  hours TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX charger_price_schedules_source ON charger_price_schedules (source);
