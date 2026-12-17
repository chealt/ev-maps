import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import { MAX_SUBSCRIPTIONS, subscriptionsResponse, toBase64Url } from "./web-push.js";

const environment = () => {
  const db = testD1("../migrations/0002_auth.sql", "../migrations/0017_push_subscriptions.sql");
  db.sqlite.exec(`INSERT INTO "user" VALUES ('u-ada', 'Ada', 'ada@example.com', 1, NULL, 0, 0)`);
  return { DB: db };
};

const call = (env, method, body) =>
  subscriptionsResponse(
    new Request("https://ev.test/api/push-subscriptions", { method, body: JSON.stringify(body) }),
    env,
    "u-ada",
    1
  );

describe("push subscriptions API", () => {
  test("stores and removes a subscription", async () => {
    const env = environment();
    const p256dh = toBase64Url(crypto.getRandomValues(new Uint8Array(65)));
    const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const endpoint = "https://push.example/1";
    expect((await call(env, "PUT", { endpoint, keys: { p256dh, auth } })).status).toBe(200);
    expect(env.DB.sqlite.query("SELECT endpoint, user_id FROM push_subscriptions").all()).toEqual([
      { endpoint, user_id: "u-ada" },
    ]);
    await call(env, "DELETE", { endpoint });
    expect(env.DB.sqlite.query("SELECT * FROM push_subscriptions").all()).toEqual([]);
  });

  test("refuses invalid subscriptions", async () => {
    const env = environment();
    expect((await call(env, "PUT", { endpoint: "http://push.example/1", keys: {} })).status).toBe(
      400
    );
    expect((await call(env, "PUT", { endpoint: "https://push.example/1", keys: {} })).status).toBe(
      400
    );
  });

  test("keeps at most MAX_SUBSCRIPTIONS devices an account", async () => {
    const env = environment();
    const p256dh = toBase64Url(crypto.getRandomValues(new Uint8Array(65)));
    const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const keys = { p256dh, auth };
    const endpoint = (index) => `https://push.example/${index}`;
    for (let index = 0; index < MAX_SUBSCRIPTIONS; index++) {
      expect((await call(env, "PUT", { endpoint: endpoint(index), keys })).status).toBe(200);
    }
    const refused = await call(env, "PUT", { endpoint: endpoint("one-more"), keys });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: `At most ${MAX_SUBSCRIPTIONS} push subscriptions`,
      limit: MAX_SUBSCRIPTIONS,
    });
    // At the cap, an existing device can still save again.
    expect((await call(env, "PUT", { endpoint: endpoint(0), keys })).status).toBe(200);
    // Removing one makes room for another.
    await call(env, "DELETE", { endpoint: endpoint(0) });
    expect((await call(env, "PUT", { endpoint: endpoint("one-more"), keys })).status).toBe(200);
    expect(
      env.DB.sqlite.query("SELECT COUNT(*) AS count FROM push_subscriptions").get().count
    ).toBe(MAX_SUBSCRIPTIONS);
  });
});
