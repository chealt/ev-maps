-- Web Push for cheap price alerts (#479, src/web-push.js): each device a
-- signed-in user turned push alerts on in has one subscription, its push
-- service's `endpoint` and the keys to encrypt to it (`p256dh`, `auth`).
-- Removed when the push service says it's gone, or when the user has no push
-- alerts left.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);
