import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import { MAX_FAVORITES, favoritesResponse, isFavoritesPath, validCharger } from "./favorites.js";

const CHARGER = {
  id: "ocm:123",
  name: "Downtown",
  address: "1 Main St",
  location: { lat: 47.5, lng: 19.04 },
};

const fakeDb = () => {
  const db = testD1("../migrations/0002_auth.sql", "../migrations/0005_favorites.sql");
  db.sqlite.exec(`
    INSERT INTO "user" VALUES ('user-1', 'Ada', 'ada@example.com', 1, NULL, 0, 0);
    INSERT INTO "user" VALUES ('user-2', 'Bob', 'bob@example.com', 1, NULL, 0, 0);
  `);
  return db;
};

// A D1 wrapper that yields before each statement, so concurrent requests
// interleave the way they can in Cloudflare Workers.
const slowDb = (db) => {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
  const slowStatement = (statement) => ({
    bind: (...values) => slowStatement(statement.bind(...values)),
    all: async () => {
      await wait();
      return statement.all();
    },
    first: async () => {
      await wait();
      return statement.first();
    },
    run: async () => {
      await wait();
      return statement.run();
    },
  });
  return {
    prepare: (sql) => slowStatement(db.prepare(sql)),
    batch: async (statements) => {
      await wait();
      return db.batch(statements);
    },
  };
};

const call = (env, method, path, body, userId = "user-1") =>
  favoritesResponse(
    new Request(`https://ev.chealt.com${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    userId
  );

describe("isFavoritesPath", () => {
  test("matches the list and one favorite", () => {
    expect(isFavoritesPath("/api/favorites")).toBe(true);
    expect(isFavoritesPath("/api/favorites/ocm%3A123")).toBe(true);
    expect(isFavoritesPath("/api/favorites/a/b")).toBe(false);
    expect(isFavoritesPath("/api/favourites")).toBe(false);
  });
});

describe("validCharger", () => {
  test("accepts the page's charger for its ID", () => {
    expect(validCharger(CHARGER, "ocm:123")).toBe(true);
    expect(validCharger({ ...CHARGER, name: null }, "ocm:123")).toBe(true);
  });

  test("refuses another ID, a missing or wrong location and long text", () => {
    expect(validCharger(CHARGER, "ocm:124")).toBe(false);
    expect(validCharger({ ...CHARGER, location: undefined }, "ocm:123")).toBe(false);
    expect(validCharger({ ...CHARGER, location: { lat: 91, lng: 0 } }, "ocm:123")).toBe(false);
    expect(validCharger({ ...CHARGER, name: "x".repeat(301) }, "ocm:123")).toBe(false);
    expect(validCharger(null, "ocm:123")).toBe(false);
  });
});

describe("favoritesResponse", () => {
  test("saves, lists newest first, and removes favorites per user", async () => {
    const env = { DB: fakeDb() };
    const other = { ...CHARGER, id: "eipa:9", name: "Other" };
    await call(env, "PUT", "/api/favorites/ocm%3A123", { charger: CHARGER, addedAt: 1 });
    await call(env, "PUT", "/api/favorites/eipa%3A9", { charger: other, addedAt: 2 });
    await call(env, "PUT", "/api/favorites/ocm%3A123", { charger: CHARGER, addedAt: 3 }, "user-2");

    const listed = await (await call(env, "GET", "/api/favorites")).json();
    expect(listed.favorites).toEqual([
      { charger: other, addedAt: 2 },
      { charger: CHARGER, addedAt: 1 },
    ]);

    await call(env, "DELETE", "/api/favorites/eipa%3A9");
    const after = await (await call(env, "GET", "/api/favorites")).json();
    expect(after.favorites.map((favorite) => favorite.charger.id)).toEqual(["ocm:123"]);
  });

  test("refuses invalid favorites, IDs and methods", async () => {
    const db = fakeDb();
    const env = { DB: db };
    const status = async (...args) => (await call(env, ...args)).status;
    expect(await status("PUT", "/api/favorites/ocm%3A123", { charger: CHARGER })).toBe(400);
    expect(await status("PUT", "/api/favorites/ocm%3A999", { charger: CHARGER, addedAt: 1 })).toBe(
      400
    );
    expect(await status("PUT", "/api/favorites/not-an-id", { charger: CHARGER, addedAt: 1 })).toBe(
      400
    );
    expect(await status("POST", "/api/favorites")).toBe(405);
    expect(db.sqlite.query("SELECT COUNT(*) AS count FROM favorites").get().count).toBe(0);
  });

  test("the cap holds when requests are sent at once", async () => {
    const db = fakeDb();
    for (let index = 0; index < MAX_FAVORITES - 1; index++) {
      db.sqlite
        .query("INSERT INTO favorites (user_id, charger_id, charger, added_at) VALUES (?, ?, ?, ?)")
        .run("user-1", `ocm:${index}`, JSON.stringify({ ...CHARGER, id: `ocm:${index}` }), index);
    }
    const env = { DB: slowDb(db) };
    const favorite = (id) => ({
      charger: { ...CHARGER, id },
      addedAt: 1000,
    });
    const responses = await Promise.all([
      call(env, "PUT", "/api/favorites/ocm%3Anew-a", favorite("ocm:new-a")),
      call(env, "PUT", "/api/favorites/ocm%3Anew-b", favorite("ocm:new-b")),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(db.sqlite.query("SELECT COUNT(*) AS count FROM favorites").get().count).toBe(
      MAX_FAVORITES
    );
    // At the cap, an existing favorite can still be saved again.
    expect(
      (
        await call(env, "PUT", "/api/favorites/ocm%3A0", {
          charger: { ...CHARGER, id: "ocm:0", name: "Updated" },
          addedAt: 2000,
        })
      ).status
    ).toBe(200);
    expect(db.sqlite.query("SELECT COUNT(*) AS count FROM favorites").get().count).toBe(
      MAX_FAVORITES
    );
    expect(
      JSON.parse(
        db.sqlite.query("SELECT charger FROM favorites WHERE charger_id = 'ocm:0'").get().charger
      ).name
    ).toBe("Updated");
  });
});
