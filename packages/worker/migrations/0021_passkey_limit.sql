-- An account may keep at most 20 passkeys, the same cap the Worker checks
-- before handing a registration to Better Auth (src/auth.js's MAX_PASSKEYS).
-- The Worker's count runs before Better Auth inserts, so concurrent
-- registrations could all pass it; this trigger makes the cap hold atomically.
CREATE TRIGGER passkey_limit_per_user
BEFORE INSERT ON "passkey"
WHEN (SELECT COUNT(*) FROM "passkey" WHERE "userId" = NEW."userId") >= 20
BEGIN
  SELECT RAISE(ABORT, 'At most 20 passkeys per account');
END;
