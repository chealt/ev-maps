-- Charger bookings, a proof of concept for admins only (src/bookings.js,
-- #461). Slots are whole hours, so two bookings of a charger overlap only
-- when they start at the same time: the partial unique index refuses a
-- second live booking of a slot, even from two requests at once.
CREATE TABLE bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- The charger as the app knows it ("source:source_id").
  charger_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  -- The slot, in milliseconds since the epoch: [slot_start, slot_end).
  slot_start INTEGER NOT NULL,
  slot_end INTEGER NOT NULL,
  -- "pending" (not paid yet), "paid" or "cancelled".
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  cancelled_at INTEGER
);

CREATE UNIQUE INDEX bookings_live_slot ON bookings (charger_id, slot_start)
  WHERE status != 'cancelled';
CREATE INDEX bookings_by_user ON bookings (user_id, slot_start);
