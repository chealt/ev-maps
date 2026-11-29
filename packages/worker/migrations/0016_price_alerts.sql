-- Cheap price alerts (#474, #478): a signed-in user asks to be told when a
-- charger's price is close to its lowest of the last 30 days
-- (src/price-alerts.js). `channel` is how: "email" for now; Web Push, SMS,
-- WhatsApp and Signal follow (#479-#482). `lang` is the page's language when
-- the alert was set, for the notification. `notified_at` is when it was last
-- sent (ms), at most once a UTC day.
CREATE TABLE price_alerts (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  charger_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  charger_name TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  created_at INTEGER NOT NULL,
  notified_at INTEGER,
  PRIMARY KEY (user_id, charger_id, channel)
);

CREATE INDEX price_alerts_charger ON price_alerts (charger_id);
