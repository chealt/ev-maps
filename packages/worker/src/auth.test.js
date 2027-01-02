// Sign-in and passkeys (src/auth.js): a magic link signs the user in and
// gives a session cookie; adding a passkey then works with any valid
// session, not just one from the last 24 hours (better-auth's freshAge,
// which locked out sessions that were older — issue #267).

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import {
  MAX_AUTH_BODY_BYTES,
  MAX_PASSKEYS,
  MAX_PASSKEY_NAME,
  MAX_USER_AGENT,
  MAX_USER_IMAGE,
  MAX_USER_NAME,
  MAX_VERIFICATION_VALUE,
  createAuth,
  deleteExpiredAuth,
  handleAuth,
  jobs,
  passkeyRefused,
} from "./auth.js";
import { testD1 } from "./test-d1.js";

const BASE_URL = "http://localhost:8787";

// better-auth reads the clock for the sessions' ages: it's fixed, and a test
// moves it on instead of waiting.
const NOW = Date.UTC(2026, 10, 24, 12);
const DAY_MS = 24 * 60 * 60 * 1000;
beforeEach(() => {
  setSystemTime(new Date(NOW));
});
afterEach(() => {
  setSystemTime();
});

// The sign-in link the email would send: without an email service it's
// logged, which the tests capture instead.
const signInLinkOf = async (auth, email) => {
  let link = null;
  const original = console.log;
  console.log = (...args) => {
    const text = args.join(" ");
    if (text.startsWith("Sign-in link for")) {
      link = text.split(": ").at(-1);
    }
  };
  try {
    await auth.handler(
      new Request(`${BASE_URL}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE_URL },
        body: JSON.stringify({ email }),
      })
    );
  } finally {
    console.log = original;
  }
  return link;
};

// The session cookie from verifying the link, as a cookie header.
const sessionCookieOf = async (auth, link) => {
  const response = await auth.handler(new Request(link));
  expect(response.status).toBe(302);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
};

const passkeyOptions = (auth, cookie) =>
  auth.handler(
    new Request(`${BASE_URL}/api/auth/passkey/generate-register-options`, {
      headers: { cookie },
    })
  );

const freshAuth = async (extraEnv = {}, baseURL = BASE_URL) => {
  const sqlite = new Database(":memory:");
  for (const name of ["0002_auth.sql", "0007_passkeys.sql", "0021_passkey_limit.sql"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
  }
  // better-auth takes a bun:sqlite database directly (its BunSqliteDialect).
  const { auth, providers } = await createAuth(
    { DB: sqlite, BETTER_AUTH_SECRET: "a".repeat(32), ...extraEnv },
    baseURL
  );
  return { auth, providers, sqlite };
};

describe("passkey registration", () => {
  test("works with any valid session, even one older than 24 hours", async () => {
    const { auth } = await freshAuth();
    const cookie = await sessionCookieOf(auth, await signInLinkOf(auth, "ada@example.com"));

    expect((await passkeyOptions(auth, cookie)).status).toBe(200);

    // The same session, a day old: still valid (it expires after a week),
    // so generating passkey options must still work (#267).
    setSystemTime(new Date(NOW + DAY_MS + 60_000));
    expect((await passkeyOptions(auth, cookie)).status).toBe(200);
  });

  test("generates options for the signed-in user", async () => {
    const { auth } = await freshAuth();
    const cookie = await sessionCookieOf(auth, await signInLinkOf(auth, "ada@example.com"));
    const response = await passkeyOptions(auth, cookie);
    const options = await response.json();
    expect(options.user.name).toBe("ada@example.com");
    expect(options.rp.name).toBe("EV Maps");
    expect(options.challenge).toBeTruthy();
  });
});

describe("passkey limits", () => {
  const auth = (userId = "user-1") => ({
    api: { getSession: async () => (userId ? { user: { id: userId } } : null) },
  });
  // The migrations' tables, with `count` passkeys of the test account.
  const db = (count) => {
    const database = testD1(
      "../migrations/0002_auth.sql",
      "../migrations/0007_passkeys.sql",
      "../migrations/0021_passkey_limit.sql"
    );
    database.sqlite
      .query(
        `INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt)
         VALUES ('user-1', 'Ada', 'ada@example.com', 1, '2026-01-01', '2026-01-01')`
      )
      .run();
    for (let index = 0; index < count; index++) {
      database.sqlite
        .query(
          `INSERT INTO "passkey" (id, userId, publicKey, credentialID, counter, deviceType, backedUp)
           VALUES (?, 'user-1', 'key', ?, 0, 'singleDevice', 0)`
        )
        .run(`passkey-${index}`, `credential-${index}`);
    }
    return database;
  };
  const request = (path, body) =>
    new Request(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const formRequest = (path, fields) =>
    new Request(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });

  test("refuses a name longer than the limit, adding or renaming", async () => {
    for (const path of [
      "/api/auth/passkey/verify-registration",
      "/api/auth/passkey/update-passkey",
    ]) {
      const response = await passkeyRefused(
        request(path, { name: "x".repeat(MAX_PASSKEY_NAME + 1), response: {} }),
        { DB: db(0) },
        auth()
      );
      expect(response.status).toBe(400);
    }
  });

  test("refuses a long name sent as a form, as Better Auth parses forms too", async () => {
    const longName = "x".repeat(MAX_PASSKEY_NAME + 1);
    for (const path of [
      "/api/auth/passkey/verify-registration",
      "/api/auth/passkey/update-passkey",
    ]) {
      const response = await passkeyRefused(
        formRequest(path, { name: longName, response: "{}" }),
        { DB: db(0) },
        auth()
      );
      expect(response.status).toBe(400);
    }
    // As in Better Auth's parser, the last of repeated fields is the name.
    const repeated = await passkeyRefused(
      formRequest("/api/auth/passkey/update-passkey", [
        ["name", "Phone"],
        ["name", longName],
      ]),
      { DB: db(0) },
      auth()
    );
    expect(repeated.status).toBe(400);
    // A short form name is left to Better Auth.
    expect(
      await passkeyRefused(
        formRequest("/api/auth/passkey/update-passkey", { name: "Phone" }),
        { DB: db(0) },
        auth()
      )
    ).toBeNull();
  });

  test("refuses a passkey beyond the account's limit", async () => {
    const response = await passkeyRefused(
      request("/api/auth/passkey/verify-registration", { name: "Phone", response: {} }),
      { DB: db(MAX_PASSKEYS) },
      auth()
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: `At most ${MAX_PASSKEYS} passkeys per account`,
      limit: MAX_PASSKEYS,
    });
  });

  test("lets the last one below the limit through", async () => {
    expect(
      await passkeyRefused(
        request("/api/auth/passkey/verify-registration", { name: "Phone", response: {} }),
        { DB: db(MAX_PASSKEYS - 1) },
        auth()
      )
    ).toBeNull();
  });

  test("the database enforces the cap when concurrent registrations pass the check together", async () => {
    const database = db(MAX_PASSKEYS - 1);
    const authApi = auth();
    // Both requests check before either inserts, as concurrent ones can.
    for (const name of ["Phone", "Laptop"]) {
      expect(
        await passkeyRefused(
          request("/api/auth/passkey/verify-registration", { name, response: {} }),
          { DB: database },
          authApi
        )
      ).toBeNull();
    }
    const insert = (id) =>
      database
        .prepare(
          `INSERT INTO "passkey" (id, userId, publicKey, credentialID, counter, deviceType, backedUp)
           VALUES (?, 'user-1', 'key', ?, 0, 'singleDevice', 0)`
        )
        .bind(id, `credential-${id}`)
        .run();
    const results = await Promise.allSettled([insert("race-1"), insert("race-2")]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(
      database.sqlite
        .query(`SELECT COUNT(*) AS count FROM "passkey" WHERE "userId" = 'user-1'`)
        .get().count
    ).toBe(MAX_PASSKEYS);
  });

  test("leaves signed-out requests to Better Auth", async () => {
    expect(
      await passkeyRefused(
        request("/api/auth/passkey/verify-registration", { name: "Phone", response: {} }),
        { DB: db(0) },
        auth(null)
      )
    ).toBeNull();
  });

  test("handleAuth applies the name limit before Better Auth", async () => {
    const { sqlite } = await freshAuth({}, "http://passkey-name-limit.test");
    const response = await handleAuth(
      new Request("http://passkey-name-limit.test/api/auth/passkey/verify-registration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "x".repeat(MAX_PASSKEY_NAME + 1), response: {} }),
      }),
      {
        DB: sqlite,
        BETTER_AUTH_SECRET: "a".repeat(32),
        BETTER_AUTH_URL: "http://passkey-name-limit.test",
      }
    );
    expect(response.status).toBe(400);
  });
});

describe("auth storage limits", () => {
  test("refuses an oversized auth request body before Better Auth stores it", async () => {
    const { sqlite } = await freshAuth({}, "http://auth-body-limit.test");
    const response = await handleAuth(
      new Request("http://auth-body-limit.test/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://auth-body-limit.test" },
        body: JSON.stringify({
          email: "ada@example.com",
          name: "x".repeat(MAX_AUTH_BODY_BYTES + 1),
        }),
      }),
      {
        DB: sqlite,
        BETTER_AUTH_SECRET: "a".repeat(32),
        BETTER_AUTH_URL: "http://auth-body-limit.test",
      }
    );
    expect(response.status).toBe(413);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM verification").get().count).toBe(0);
  });

  test("does not store oversized OAuth state in the verification table", async () => {
    const { auth, sqlite } = await freshAuth(
      { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
      "http://auth-state-limit.test"
    );
    const original = console.error;
    console.error = () => {};
    let response;
    try {
      response = await auth.handler(
        new Request("http://auth-state-limit.test/api/auth/sign-in/social", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://auth-state-limit.test",
          },
          body: JSON.stringify({
            provider: "google",
            callbackURL: `/${"x".repeat(MAX_VERIFICATION_VALUE)}`,
          }),
        })
      );
    } finally {
      console.error = original;
    }
    expect(response.status).toBe(500);
    expect(sqlite.query("SELECT COUNT(*) AS count FROM verification").get().count).toBe(0);
  });

  test("clips a magic-link user's name to the user name limit", async () => {
    const { auth, sqlite } = await freshAuth({}, "http://auth-name-limit.test");
    let link = null;
    const original = console.log;
    console.log = (...args) => {
      const text = args.join(" ");
      if (text.startsWith("Sign-in link for")) {
        link = text.split(": ").at(-1);
      }
    };
    try {
      await auth.handler(
        new Request("http://auth-name-limit.test/api/auth/sign-in/magic-link", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://auth-name-limit.test",
          },
          body: JSON.stringify({
            email: "ada@example.com",
            name: "x".repeat(MAX_USER_NAME + 1000),
          }),
        })
      );
    } finally {
      console.log = original;
    }
    expect(link).toBeTruthy();
    const response = await auth.handler(new Request(link));
    expect(response.status).toBe(302);
    const row = sqlite.query('SELECT name FROM "user" WHERE email = ?').get("ada@example.com");
    expect(row.name).toHaveLength(MAX_USER_NAME);
  });

  test("clips names and images saved through update-user", async () => {
    const { auth, sqlite } = await freshAuth({}, "http://auth-update-limit.test");
    const cookie = await sessionCookieOf(auth, await signInLinkOf(auth, "ada@example.com"));
    const response = await auth.handler(
      new Request("http://auth-update-limit.test/api/auth/update-user", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://auth-update-limit.test",
          cookie,
        },
        body: JSON.stringify({
          name: "x".repeat(MAX_USER_NAME + 100),
          image: `https://example.com/${"x".repeat(MAX_USER_IMAGE + 100)}`,
        }),
      })
    );
    expect(response.status).toBe(200);
    const row = sqlite
      .query('SELECT length(name) AS name, length(image) AS image FROM "user" WHERE email = ?')
      .get("ada@example.com");
    expect(row).toEqual({ name: MAX_USER_NAME, image: MAX_USER_IMAGE });
  });

  test("clips the User-Agent stored with a session", async () => {
    const { auth, sqlite } = await freshAuth({}, "http://auth-agent-limit.test");
    const link = await signInLinkOf(auth, "ada@example.com");
    const response = await auth.handler(
      new Request(link, {
        headers: { "user-agent": "x".repeat(MAX_USER_AGENT + 100) },
      })
    );
    expect(response.status).toBe(302);
    const row = sqlite.query('SELECT length("userAgent") AS len FROM "session"').get();
    expect(row.len).toBe(MAX_USER_AGENT);
  });
});

describe("notifications Worker binding", () => {
  test("sends sign-in links through env.EMAIL when bound", async () => {
    const sent = [];
    const EMAIL = {
      canSendEmail: async () => true,
      sendSignInLink: async (payload) => {
        sent.push(payload);
      },
    };
    const { auth, providers } = await freshAuth({ EMAIL }, "https://ev.chealt.com");
    expect(providers).toContain("email");
    const response = await auth.handler(
      new Request("https://ev.chealt.com/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://ev.chealt.com" },
        body: JSON.stringify({ email: "ada@example.com" }),
      })
    );
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].email).toBe("ada@example.com");
    expect(sent[0].url).toStartWith("https://ev.chealt.com/api/auth/magic-link/verify?token=");
  });

  test("omits email provider on non-local hosts when env.EMAIL is absent or disabled", async () => {
    const withoutBinding = await freshAuth({}, "https://ev.chealt.com");
    expect(withoutBinding.providers).not.toContain("email");

    const disabled = await freshAuth(
      { EMAIL: { canSendEmail: async () => false } },
      "https://ev.chealt.com"
    );
    expect(disabled.providers).not.toContain("email");
  });
});

// The auth tables Better Auth grows on every sign-in (src/auth.js's
// deleteExpiredAuth).
const isoAt = (offsetMs) => new Date(NOW + offsetMs).toISOString();

const authDb = async () => {
  const db = testD1("../migrations/0002_auth.sql");
  await db
    .prepare(
      'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)'
    )
    .bind("user-1", "Ada", "ada@example.com", isoAt(0), isoAt(0))
    .run();
  return db;
};

const insertRow = (db, table, row) =>
  db
    .prepare(
      table === "session"
        ? 'INSERT INTO "session" (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?)'
        : 'INSERT INTO "verification" (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(...row)
    .run();

const sessionRow = (id, expiresAt) => [id, expiresAt, `token-${id}`, isoAt(0), isoAt(0), "user-1"];
const verificationRow = (id, expiresAt) => [
  id,
  `auth-state:${id}`,
  "{}",
  expiresAt,
  isoAt(0),
  isoAt(0),
];

const idsIn = async (db, table) =>
  (await db.prepare(`SELECT id FROM "${table}" ORDER BY id`).all()).results.map(({ id }) => id);

describe("deleteExpiredAuth", () => {
  test("deletes the expired sessions and sign-in state, keeping the live ones", async () => {
    const db = await authDb();
    await insertRow(db, "session", sessionRow("expired", isoAt(-60_000)));
    await insertRow(db, "session", sessionRow("live", isoAt(DAY_MS)));
    await insertRow(db, "verification", verificationRow("expired", isoAt(-60_000)));
    await insertRow(db, "verification", verificationRow("live", isoAt(15 * 60_000)));

    await deleteExpiredAuth(db, NOW);

    expect(await idsIn(db, "session")).toEqual(["live"]);
    expect(await idsIn(db, "verification")).toEqual(["live"]);
    // The account is kept: its session expired, not it.
    expect(await db.prepare('SELECT COUNT(*) AS count FROM "user"').first()).toMatchObject({
      count: 1,
    });
  });

  test("deletes a session once it expires, and not before", async () => {
    const db = await authDb();
    await insertRow(db, "session", sessionRow("session", isoAt(7 * DAY_MS)));

    await deleteExpiredAuth(db, NOW + 6 * DAY_MS);
    expect(await idsIn(db, "session")).toEqual(["session"]);

    await deleteExpiredAuth(db, NOW + 8 * DAY_MS);
    expect(await idsIn(db, "session")).toEqual([]);
  });

  test("runs from the scheduled job, and does nothing without a database", async () => {
    expect(jobs).toMatchObject([{ name: "delete expired auth", cron: "*/15 * * * *" }]);
    const db = await authDb();
    await insertRow(db, "session", sessionRow("expired", isoAt(-60_000)));
    await insertRow(db, "session", sessionRow("live", isoAt(DAY_MS)));

    // The beforeEach clock is NOW, so the job's own "now" sees the expired one.
    await jobs[0].run({ DB: db });
    expect(await idsIn(db, "session")).toEqual(["live"]);
    await deleteExpiredAuth(null);
  });
});
