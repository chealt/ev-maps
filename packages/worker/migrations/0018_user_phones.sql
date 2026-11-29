-- SMS for cheap price alerts (#480, src/sms.js): a signed-in user's phone
-- number (E.164), kept once Twilio Verify confirmed they got a code on it.
-- Removed with the user, or when they remove it.
CREATE TABLE user_phones (
  user_id TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  phone TEXT NOT NULL,
  verified_at INTEGER NOT NULL
);
